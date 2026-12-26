import {
  Injectable,
  UnauthorizedException,
  BadRequestException,
  ConflictException,
  Logger,
} from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { ConfigService } from '@nestjs/config';
import * as crypto from 'crypto';
import { authenticator } from 'otplib';
import { UsersService } from '../users/users.service';
import { TenantsService } from '../tenants/tenants.service';
import { MailService } from '../mail/mail.service';
import { BillingService } from '../billing/billing.service';
import { EmailConnectionsService } from '../email-connections/email-connections.service';
import { RefreshToken } from './entities/refresh-token.entity';
import { PasswordResetToken } from './entities/password-reset-token.entity';
import { EmailVerificationToken } from './entities/email-verification-token.entity';
import { RegisterDto } from './dto/register.dto';
import { LoginDto } from './dto/login.dto';
import { hashPassword, comparePassword } from '../../common/helpers/crypto.helper';
import { encrypt, decrypt, isEncrypted } from '../hmrc/crypto.util';
import { User } from '../users/entities/user.entity';
import type { Tenant } from '../tenants/entities/tenant.entity';
import type {
  AuthResponse,
  AuthUserResponse,
  SessionResponse,
  TokensResponse,
} from './types/auth-response.type';
import type { JwtPayload } from './strategies/jwt.strategy';
import {
  EMPTY_PERMISSIONS,
  OWNER_PERMISSIONS,
  audienceForRole,
  isPlatformAdmin,
  normalizePermissions,
  resolveAppRole,
  type AppRole,
  type AuthTokenAudience,
  type StaffPermissions,
} from '../users/permissions';
import { TurnstileService } from './turnstile.service';

const RESET_TOKEN_EXPIRY_HOURS = 1;
const VERIFY_TOKEN_EXPIRY_HOURS = 24;

@Injectable()
export class AuthService {
  private readonly logger = new Logger(AuthService.name);

  constructor(
    private readonly usersService: UsersService,
    private readonly tenantsService: TenantsService,
    private readonly billingService: BillingService,
    private readonly jwtService: JwtService,
    private readonly configService: ConfigService,
    private readonly mailService: MailService,
    private readonly emailConnectionsService: EmailConnectionsService,
    private readonly turnstileService: TurnstileService,
    @InjectRepository(RefreshToken)
    private readonly refreshTokenRepo: Repository<RefreshToken>,
    @InjectRepository(PasswordResetToken)
    private readonly passwordResetTokenRepo: Repository<PasswordResetToken>,
    @InjectRepository(EmailVerificationToken)
    private readonly emailVerificationTokenRepo: Repository<EmailVerificationToken>,
  ) {}

  // ── Register ────────────────────────────────────────────────────────────

  async register(dto: RegisterDto): Promise<AuthResponse> {
    await this.turnstileService.assertValid(dto.captchaToken);

    const email = dto.email.toLowerCase();
    const exists = await this.usersService.emailExists(email);
    if (exists) {
      throw new ConflictException('An account with this email already exists');
    }

    await this.billingService.assertTrialDomainAvailable(email);

    const passwordHash = await hashPassword(dto.password);
    const role = await this.usersService.findOrCreateOwnerRole();

    // Each registration creates a new tenant (accounting firm)
    // Pre-fill contact info from the registering user so Firm Details isn't blank
    const tenant = await this.tenantsService.create(dto.practiceName, {
      contactName: `${dto.firstName} ${dto.lastName}`.trim(),
      contactEmail: email,
    });

    const trialTenant = await this.billingService.startTrialForNewTenant(tenant.id, email);

    const user = await this.usersService.create({
      firstName: dto.firstName,
      lastName: dto.lastName,
      firmName: dto.practiceName,
      email,
      passwordHash,
      role,
      tenantId: tenant.id,
      permissions: OWNER_PERMISSIONS,
    });

    const tokens = await this.issueTokens(user.id, user.email, tenant.id, false);

    // Send emails before returning — fire-and-forget fails on serverless (Vercel)
    try {
      await this.mailService.sendWelcomeEmail(user.email, user.firstName, {
        trialEndsAt: trialTenant.trialEndsAt ?? undefined,
      });
    } catch (err: unknown) {
      this.logger.error('Failed to send welcome email', err);
    }
    try {
      await this.sendVerificationEmail(user.id, user.email);
    } catch (err: unknown) {
      this.logger.error('Failed to send verification email', err);
    }

    return {
      ...tokens,
      user: await this.buildAuthUser(user),
    };
  }

  // ── Login ────────────────────────────────────────────────────────────────

  async login(dto: LoginDto): Promise<AuthResponse> {
    await this.turnstileService.assertValid(dto.captchaToken);

    const user = await this.usersService.findByEmail(dto.email.toLowerCase());

    // Generic message — never reveal whether the email exists
    const invalidCredentials = new UnauthorizedException('Invalid credentials');
    if (!user || !user.isActive) throw invalidCredentials;

    // Platform admins must use POST /auth/admin/login
    if (isPlatformAdmin(user.role?.name)) {
      throw new UnauthorizedException('Use the admin sign-in page');
    }

    const passwordMatch = await comparePassword(dto.password, user.passwordHash);
    if (!passwordMatch) throw invalidCredentials;

    // Deactivated firm — block all tenant users after password is verified.
    // Expired / unpaid billing: still allow login so owners can open Checkout.
    if (user.tenantId) {
      const tenant = await this.tenantsService.findById(user.tenantId);
      if (!tenant || !tenant.isActive) {
        throw new UnauthorizedException(
          'This firm account has been deactivated. Please contact support.',
        );
      }
    }

    await this.usersService.updateLastLogin(user.id);

    // If email not verified, silently resend verification email so user isn't stuck
    if (!user.isEmailVerified) {
      try {
        await this.sendVerificationEmail(user.id, user.email);
      } catch (err: unknown) {
        this.logger.error('Failed to resend verification email on login', err);
      }
    }

    // MFA gate — issue a short-lived challenge token instead of full access tokens
    if (user.mfaEnabled && user.totpSecret) {
      const mfaToken = this.jwtService.sign(
        { sub: user.id, email: user.email, tenantId: user.tenantId ?? '', type: 'mfa_challenge' },
        { expiresIn: '5m' },
      );
      return {
        accessToken: '',
        refreshToken: '',
        accessTokenExpiresAt: '',
        requiresMfa: true,
        mfaToken,
        user: await this.buildAuthUser(user),
      };
    }

    const tokens = await this.issueTokens(user.id, user.email, user.tenantId ?? '', false);

    return {
      ...tokens,
      user: await this.buildAuthUser(user),
    };
  }

  /**
   * Platform product-owner admin login.
   * Rejects firm owner/staff — they must use POST /auth/login.
   */
  async adminLogin(dto: LoginDto): Promise<AuthResponse> {
    await this.turnstileService.assertValid(dto.captchaToken);

    const user = await this.usersService.findByEmail(dto.email.toLowerCase());

    const invalidCredentials = new UnauthorizedException('Invalid credentials');
    if (!user || !user.isActive) throw invalidCredentials;
    if (!isPlatformAdmin(user.role?.name)) throw invalidCredentials;

    const passwordMatch = await comparePassword(dto.password, user.passwordHash);
    if (!passwordMatch) throw invalidCredentials;

    await this.usersService.updateLastLogin(user.id);

    if (user.mfaEnabled && user.totpSecret) {
      const mfaToken = this.jwtService.sign(
        {
          sub: user.id,
          email: user.email,
          tenantId: '',
          type: 'mfa_challenge',
          audience: 'admin',
        },
        { expiresIn: '5m' },
      );
      return {
        accessToken: '',
        refreshToken: '',
        accessTokenExpiresAt: '',
        requiresMfa: true,
        mfaToken,
        user: await this.buildAuthUser(user),
      };
    }

    const tokens = await this.issueTokens(user.id, user.email, '', false);

    return {
      ...tokens,
      user: await this.buildAuthUser(user),
    };
  }

  // ── MFA ──────────────────────────────────────────────────────────────────

  /**
   * Generates a TOTP secret and returns an otpauth:// URL for QR code display.
   * Nothing is saved yet — the user must confirm with a code via enableMfa().
   * Returns a short-lived setupToken (JWT) so the secret is passed securely
   * when the user calls enableMfa().
   */
  async setupMfa(
    userId: string,
  ): Promise<{ secret: string; otpauthUrl: string; setupToken: string }> {
    const user = await this.usersService.findById(userId);
    if (!user) throw new UnauthorizedException();

    const secret = authenticator.generateSecret();
    const otpauthUrl = authenticator.keyuri(user.email, 'My Tax Diary', secret);

    // Encode the secret in a short-lived JWT so no DB write is needed before confirmation
    const encryptionKey = this.configService.get<string>('hmrc.encryptionKey');
    const storedSecret = encryptionKey ? encrypt(secret, encryptionKey) : secret;

    const setupToken = this.jwtService.sign(
      { sub: userId, totpSecret: storedSecret, type: 'mfa_setup' },
      { expiresIn: '10m' },
    );

    return { secret, otpauthUrl, setupToken };
  }

  /** Verifies the TOTP code against the setup token and permanently enables MFA. */
  async enableMfa(userId: string, setupToken: string, code: string): Promise<void> {
    let payload: { sub: string; totpSecret: string; type: string };
    try {
      payload = this.jwtService.verify(setupToken) as typeof payload;
    } catch {
      throw new BadRequestException('Setup session expired. Please start MFA setup again.');
    }

    if (payload.type !== 'mfa_setup' || payload.sub !== userId) {
      throw new BadRequestException('Invalid setup token.');
    }

    const encryptionKey = this.configService.get<string>('hmrc.encryptionKey');
    const plainSecret =
      encryptionKey && isEncrypted(payload.totpSecret)
        ? decrypt(payload.totpSecret, encryptionKey)
        : payload.totpSecret;

    const isValid = authenticator.verify({ token: code, secret: plainSecret });
    if (!isValid) {
      throw new BadRequestException('Invalid code. Please try again.');
    }

    // Save encrypted secret and enable MFA
    await this.usersService.setMfa(userId, payload.totpSecret, true);
  }

  /** Verifies password + TOTP code, then disables MFA for the account. */
  async disableMfa(userId: string, password: string, code: string): Promise<void> {
    const user = await this.usersService.findById(userId);
    if (!user) throw new UnauthorizedException();

    const passwordMatch = await comparePassword(password, user.passwordHash);
    if (!passwordMatch) throw new BadRequestException('Incorrect password.');

    if (!user.mfaEnabled || !user.totpSecret) {
      throw new BadRequestException('MFA is not enabled on this account.');
    }

    const encryptionKey = this.configService.get<string>('hmrc.encryptionKey');
    const plainSecret =
      encryptionKey && isEncrypted(user.totpSecret)
        ? decrypt(user.totpSecret, encryptionKey)
        : user.totpSecret;

    const isValid = authenticator.verify({ token: code, secret: plainSecret });
    if (!isValid) throw new BadRequestException('Invalid code. Please try again.');

    await this.usersService.setMfa(userId, null, false);
  }

  /** Verifies MFA challenge token + TOTP code, then issues full access/refresh tokens. */
  async verifyMfaChallenge(mfaToken: string, code: string): Promise<AuthResponse> {
    let payload: { sub: string; email: string; tenantId: string; type: string };
    try {
      payload = this.jwtService.verify(mfaToken) as typeof payload;
    } catch {
      throw new UnauthorizedException('MFA session expired. Please sign in again.');
    }

    if (payload.type !== 'mfa_challenge') {
      throw new UnauthorizedException('Invalid MFA token.');
    }

    const user = await this.usersService.findById(payload.sub);
    if (!user || !user.isActive) throw new UnauthorizedException('User not found.');
    if (!user.mfaEnabled || !user.totpSecret) {
      throw new BadRequestException('MFA is not configured for this account.');
    }

    if (user.tenantId) {
      const tenant = await this.tenantsService.findById(user.tenantId);
      if (!tenant || !tenant.isActive) {
        throw new UnauthorizedException(
          'This firm account has been deactivated. Please contact support.',
        );
      }
    }

    const encryptionKey = this.configService.get<string>('hmrc.encryptionKey');
    const plainSecret =
      encryptionKey && isEncrypted(user.totpSecret)
        ? decrypt(user.totpSecret, encryptionKey)
        : user.totpSecret;

    const isValid = authenticator.verify({ token: code, secret: plainSecret });
    if (!isValid) throw new UnauthorizedException('Invalid code. Please try again.');

    const tokens = await this.issueTokens(user.id, user.email, user.tenantId ?? '', true);

    return {
      ...tokens,
      user: await this.buildAuthUser(user),
    };
  }

  // ── Forgot password ──────────────────────────────────────────────────────

  async forgotPassword(email: string, captchaToken?: string): Promise<void> {
    await this.turnstileService.assertValid(captchaToken);

    const user = await this.usersService.findByEmail(email.toLowerCase());

    // Always return silently — prevents user enumeration attacks
    if (!user || !user.isActive) return;

    // Invalidate any existing unused tokens for this user
    await this.passwordResetTokenRepo.update(
      { user: { id: user.id }, isUsed: false },
      { isUsed: true },
    );

    // Generate raw token, store only the hash
    const rawToken = crypto.randomBytes(32).toString('hex');
    const tokenHash = crypto.createHash('sha256').update(rawToken).digest('hex');

    const expiresAt = new Date();
    expiresAt.setHours(expiresAt.getHours() + RESET_TOKEN_EXPIRY_HOURS);

    const resetToken = this.passwordResetTokenRepo.create({
      user,
      tokenHash,
      expiresAt,
      isUsed: false,
    });
    await this.passwordResetTokenRepo.save(resetToken);

    const frontendUrl =
      this.configService.get<string>('app.frontendUrl') ?? 'http://localhost:3000';
    const resetUrl = `${frontendUrl}/reset-password?token=${rawToken}`;

    await this.mailService.sendPasswordResetEmail(user.email, resetUrl);
  }

  // ── Reset password ───────────────────────────────────────────────────────

  async resetPassword(rawToken: string, newPassword: string): Promise<void> {
    const tokenHash = crypto.createHash('sha256').update(rawToken).digest('hex');

    const resetToken = await this.passwordResetTokenRepo.findOne({
      where: { tokenHash, isUsed: false },
      relations: ['user'],
    });

    if (!resetToken || resetToken.expiresAt < new Date()) {
      throw new BadRequestException('Invalid or expired reset link. Please request a new one.');
    }

    // Mark token as used before any other write (single-use)
    await this.passwordResetTokenRepo.update(resetToken.id, { isUsed: true });

    const passwordHash = await hashPassword(newPassword);
    await this.usersService.updatePassword(resetToken.user.id, passwordHash);

    // Revoke all refresh tokens — force re-login after password change
    await this.refreshTokenRepo.update(
      { user: { id: resetToken.user.id }, isRevoked: false },
      { isRevoked: true },
    );
  }

  // ── Get profile ──────────────────────────────────────────────────────────

  async getProfile(userId: string) {
    const user = await this.usersService.findById(userId);
    if (!user) throw new UnauthorizedException();

    return this.buildAuthUser(user);
  }

  async updateProfile(userId: string, firstName: string, lastName: string) {
    const updated = await this.usersService.updateName(userId, firstName.trim(), lastName.trim());
    return this.buildAuthUser(updated);
  }

  // ── Refresh tokens ───────────────────────────────────────────────────────

  /**
   * Validates the access token or refreshes when expired / expiring within 60s.
   * Used by GET /auth/session on app load.
   */
  async restoreSession(
    rawAccessToken?: string,
    rawRefreshToken?: string,
  ): Promise<SessionResponse & Partial<TokensResponse>> {
    const refreshBufferMs = 60_000;

    if (rawAccessToken) {
      try {
        const payload = this.jwtService.verify(rawAccessToken) as JwtPayload;
        const expMs = (payload.exp ?? 0) * 1000;
        const user = await this.getProfile(payload.sub);
        const accessTokenExpiresAt = new Date(expMs).toISOString();

        if (rawRefreshToken && expMs - Date.now() < refreshBufferMs) {
          const tokens = await this.refreshTokens(rawRefreshToken);
          return {
            user,
            accessTokenExpiresAt: tokens.accessTokenExpiresAt,
            refreshed: true,
            accessToken: tokens.accessToken,
            refreshToken: tokens.refreshToken,
          };
        }

        return { user, accessTokenExpiresAt, refreshed: false };
      } catch {
        // Access token invalid or expired — fall through to refresh
      }
    }

    if (rawRefreshToken) {
      const tokens = await this.refreshTokens(rawRefreshToken);
      const payload = this.jwtService.decode(tokens.accessToken) as JwtPayload;
      const user = await this.getProfile(payload.sub);
      return {
        user,
        accessTokenExpiresAt: tokens.accessTokenExpiresAt,
        refreshed: true,
        accessToken: tokens.accessToken,
        refreshToken: tokens.refreshToken,
      };
    }

    throw new UnauthorizedException('No valid session');
  }

  async refreshTokens(rawRefreshToken: string): Promise<TokensResponse> {
    const tokenHash = crypto.createHash('sha256').update(rawRefreshToken).digest('hex');

    const stored = await this.refreshTokenRepo.findOne({
      where: { tokenHash, isRevoked: false },
      relations: ['user'],
    });

    if (!stored || stored.expiresAt < new Date()) {
      throw new UnauthorizedException('Invalid or expired refresh token');
    }

    // Revoke used token immediately (rotation)
    await this.refreshTokenRepo.update(stored.id, { isRevoked: true });

    if (!stored.user.isActive) {
      throw new UnauthorizedException('User no longer exists');
    }

    if (stored.user.tenantId) {
      const tenant = await this.tenantsService.findById(stored.user.tenantId);
      if (!tenant || !tenant.isActive) {
        throw new UnauthorizedException(
          'This firm account has been deactivated. Please contact support.',
        );
      }
      // Allow refresh when billing is expired so Checkout can complete.
    }

    // Preserve MFA flag from the original login session across rotation
    return this.issueTokens(
      stored.user.id,
      stored.user.email,
      stored.user.tenantId ?? '',
      stored.mfaAuthenticated ?? false,
    );
  }

  // ── Logout ───────────────────────────────────────────────────────────────

  async logout(userId: string, rawRefreshToken?: string): Promise<void> {
    if (rawRefreshToken) {
      const tokenHash = crypto.createHash('sha256').update(rawRefreshToken).digest('hex');
      await this.refreshTokenRepo.update({ tokenHash }, { isRevoked: true });
    } else {
      // Revoke all refresh tokens for the user if no specific token provided
      await this.refreshTokenRepo.update(
        { user: { id: userId }, isRevoked: false },
        { isRevoked: true },
      );
    }
  }

  // ── Email verification ────────────────────────────────────────────────────

  async sendVerificationEmail(userId: string, email: string): Promise<void> {
    // Invalidate any existing unused verification tokens for this user
    await this.emailVerificationTokenRepo.update(
      { user: { id: userId }, isUsed: false },
      { isUsed: true },
    );

    const rawToken = crypto.randomBytes(32).toString('hex');
    const tokenHash = crypto.createHash('sha256').update(rawToken).digest('hex');

    const expiresAt = new Date();
    expiresAt.setHours(expiresAt.getHours() + VERIFY_TOKEN_EXPIRY_HOURS);

    const verifyToken = this.emailVerificationTokenRepo.create({
      user: { id: userId } as User,
      tokenHash,
      expiresAt,
      isUsed: false,
    });
    await this.emailVerificationTokenRepo.save(verifyToken);

    const frontendUrl =
      this.configService.get<string>('app.frontendUrl') ?? 'http://localhost:3000';
    const verifyUrl = `${frontendUrl}/verify-email?token=${rawToken}`;

    await this.mailService.sendEmailVerificationEmail(email, verifyUrl);
  }

  async verifyEmail(rawToken: string): Promise<void> {
    const tokenHash = crypto.createHash('sha256').update(rawToken).digest('hex');

    const verifyToken = await this.emailVerificationTokenRepo.findOne({
      where: { tokenHash, isUsed: false },
      relations: ['user'],
    });

    if (!verifyToken || verifyToken.expiresAt < new Date()) {
      throw new BadRequestException(
        'Invalid or expired verification link. Please request a new one.',
      );
    }

    // Mark token as used
    await this.emailVerificationTokenRepo.update(verifyToken.id, { isUsed: true });

    // Mark the user's email as verified
    await this.usersService.markEmailVerified(verifyToken.user.id);
  }

  // ── Private helpers ──────────────────────────────────────────────────────

  async issueSession(user: User, mfaAuthenticated = false): Promise<AuthResponse> {
    const tokens = await this.issueTokens(
      user.id,
      user.email,
      user.tenantId ?? '',
      mfaAuthenticated,
    );
    return { ...tokens, user: await this.buildAuthUser(user) };
  }

  private async buildAuthUser(user: User): Promise<AuthUserResponse> {
    const tenant = user.tenantId ? await this.tenantsService.findById(user.tenantId) : null;
    return this.toAuthUser(user, tenant);
  }

  private async toAuthUser(user: User, tenant?: Tenant | null): Promise<AuthUserResponse> {
    const role = resolveAppRole(user.role?.name);
    const permissions =
      role === 'admin' ? EMPTY_PERMISSIONS : normalizePermissions(user.permissions, role);
    const trialEndsAt = tenant?.trialEndsAt ? new Date(tenant.trialEndsAt).toISOString() : null;
    // Owners who signed up via Google (or never finished firm profile) see a banner.
    const needsFirmDetails =
      role === 'owner' && tenant ? !this.tenantsService.isFirmProfileComplete(tenant) : false;
    const firmMailboxConnected = tenant
      ? await this.emailConnectionsService.isFirmMailboxConnected(tenant.id)
      : false;
    const needsMailboxConnection = role === 'owner' && tenant ? !firmMailboxConnected : false;
    return {
      id: user.id,
      name: `${user.firstName} ${user.lastName}`,
      firstName: user.firstName,
      lastName: user.lastName,
      email: user.email,
      firmName: tenant?.firmName ?? user.firmName,
      isEmailVerified: user.isEmailVerified,
      mfaEnabled: user.mfaEnabled,
      tenantId: user.tenantId ?? null,
      role,
      permissions,
      billingStatus: tenant?.billingStatus ?? null,
      trialEndsAt,
      needsFirmDetails,
      needsMailboxConnection,
      firmMailboxConnected,
    };
  }

  private async roleAndPermissions(userId: string): Promise<{
    role: AppRole;
    audience: AuthTokenAudience;
    permissions: StaffPermissions;
  }> {
    const user = await this.usersService.findById(userId);
    const role = resolveAppRole(user?.role?.name);
    const audience = audienceForRole(role);
    const permissions =
      role === 'admin' ? EMPTY_PERMISSIONS : normalizePermissions(user?.permissions, role);
    return { role, audience, permissions };
  }

  private async issueTokens(
    userId: string,
    email: string,
    tenantId: string,
    mfaAuthenticated = false,
  ): Promise<TokensResponse> {
    const { role, audience, permissions } = await this.roleAndPermissions(userId);
    const payload: JwtPayload = {
      sub: userId,
      email,
      tenantId: role === 'admin' ? '' : tenantId,
      mfaAuthenticated,
      role,
      audience,
      permissions,
    };
    const jwtExpiresIn = this.configService.get<string>('auth.jwtExpiresIn');
    const accessToken = this.jwtService.sign(payload, {
      expiresIn: jwtExpiresIn as `${number}${'s' | 'm' | 'h' | 'd'}`,
    });

    const decoded = this.jwtService.decode(accessToken) as { exp?: number };
    const accessTokenExpiresAt = new Date((decoded?.exp ?? 0) * 1000).toISOString();

    const rawRefreshToken = crypto.randomBytes(40).toString('hex');
    const tokenHash = crypto.createHash('sha256').update(rawRefreshToken).digest('hex');

    const refreshExpiresIn = this.configService.get<string>('auth.refreshTokenExpiresIn') ?? '7d';
    const expiresAt = this.parseExpiresIn(refreshExpiresIn);

    const refreshTokenEntity = this.refreshTokenRepo.create({
      user: { id: userId } as User,
      tokenHash,
      expiresAt,
      isRevoked: false,
      mfaAuthenticated,
    });
    await this.refreshTokenRepo.save(refreshTokenEntity);

    return { accessToken, refreshToken: rawRefreshToken, accessTokenExpiresAt };
  }

  /** Parses duration strings like '7d', '1h', '30m' into a future Date. */
  private parseExpiresIn(expiresIn: string): Date {
    const date = new Date();
    const match = expiresIn.match(/^(\d+)([smhd])$/);
    if (!match) {
      date.setDate(date.getDate() + 7);
      return date;
    }
    const value = parseInt(match[1], 10);
    switch (match[2]) {
      case 's':
        date.setSeconds(date.getSeconds() + value);
        break;
      case 'm':
        date.setMinutes(date.getMinutes() + value);
        break;
      case 'h':
        date.setHours(date.getHours() + value);
        break;
      case 'd':
        date.setDate(date.getDate() + value);
        break;
    }
    return date;
  }
}
