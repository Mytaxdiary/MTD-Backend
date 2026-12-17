import {
  BadRequestException,
  ConflictException,
  Injectable,
  Logger,
  ServiceUnavailableException,
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { InjectRepository } from '@nestjs/typeorm';
import { Issuer, generators, type Client, type TokenSet } from 'openid-client';
import { IsNull, Repository } from 'typeorm';
import { JwtService } from '@nestjs/jwt';
import * as crypto from 'crypto';
import { TenantsService } from '../tenants/tenants.service';
import { UsersService } from '../users/users.service';
import { BillingService } from '../billing/billing.service';
import { TeamService } from '../team/team.service';
import { MailService } from '../mail/mail.service';
import { isPlatformAdmin, OWNER_PERMISSIONS } from '../users/permissions';
import { hashPassword } from '../../common/helpers/crypto.helper';
import { AuthService } from './auth.service';
import {
  OAuthTransaction,
  type OAuthTransactionPurpose,
} from './entities/oauth-transaction.entity';
import { UserSocialAccount, type SocialProvider } from './entities/user-social-account.entity';
import type { User } from '../users/entities/user.entity';

const GOOGLE_ISSUER = 'https://accounts.google.com';
const OAUTH_TTL_MS = 10 * 60_000;

export type SocialCallbackResult =
  | {
      kind: 'session';
      accessToken: string;
      refreshToken: string;
      returnPath: string;
      /** True only when a new firm owner was created in this OAuth callback. */
      isNewOwnerSignup?: boolean;
    }
  | {
      kind: 'mfa';
      mfaToken: string;
      returnPath: string;
      isNewOwnerSignup?: boolean;
    }
  | { kind: 'linked'; returnPath: string }
  | { kind: 'error'; code: string; returnPath: string };

type SocialIdentity = {
  provider: SocialProvider;
  sub: string;
  issuer: string;
  email: string;
  emailVerified: boolean;
  firstName: string;
  lastName: string;
  microsoftTid?: string | null;
};

@Injectable()
export class SocialAuthService {
  private readonly logger = new Logger(SocialAuthService.name);
  private googleClientPromise: Promise<Client> | null = null;
  private microsoftClientPromise: Promise<Client> | null = null;

  constructor(
    private readonly configService: ConfigService,
    private readonly jwtService: JwtService,
    private readonly usersService: UsersService,
    private readonly tenantsService: TenantsService,
    private readonly billingService: BillingService,
    private readonly teamService: TeamService,
    private readonly mailService: MailService,
    private readonly authService: AuthService,
    @InjectRepository(OAuthTransaction)
    private readonly oauthTxRepo: Repository<OAuthTransaction>,
    @InjectRepository(UserSocialAccount)
    private readonly socialAccountRepo: Repository<UserSocialAccount>,
  ) {}

  isGoogleConfigured(): boolean {
    const id = this.configService.get<string>('socialAuth.google.clientId') ?? '';
    const secret = this.configService.get<string>('socialAuth.google.clientSecret') ?? '';
    const redirect = this.configService.get<string>('socialAuth.google.redirectUri') ?? '';
    return Boolean(id && secret && redirect);
  }

  isMicrosoftConfigured(): boolean {
    const id = this.configService.get<string>('socialAuth.microsoft.clientId') ?? '';
    const secret = this.configService.get<string>('socialAuth.microsoft.clientSecret') ?? '';
    const redirect = this.configService.get<string>('socialAuth.microsoft.redirectUri') ?? '';
    return Boolean(id && secret && redirect);
  }

  async listLinkedProviders(userId: string): Promise<{
    googleConfigured: boolean;
    microsoftConfigured: boolean;
    providers: Array<{
      provider: 'google' | 'microsoft';
      email: string | null;
      linkedAt: string;
      lastLoginAt: string | null;
    }>;
    hasPassword: boolean;
    canUnlinkGoogle: boolean;
    canUnlinkMicrosoft: boolean;
  }> {
    const user = await this.usersService.findById(userId);
    if (!user || !user.isActive) throw new UnauthorizedException();
    if (isPlatformAdmin(user.role?.name)) {
      throw new BadRequestException('Social login is only for firm accounts.');
    }

    const links = await this.socialAccountRepo.find({
      where: { userId },
      order: { linkedAt: 'ASC' },
    });

    const hasPassword = user.hasPassword !== false;
    const googleLinked = links.some((l) => l.provider === 'google');
    const microsoftLinked = links.some((l) => l.provider === 'microsoft');
    // Block unlink when this provider is the only way in (no password, no other provider).
    const canUnlinkGoogle = googleLinked && (hasPassword || links.length > 1);
    const canUnlinkMicrosoft = microsoftLinked && (hasPassword || links.length > 1);

    return {
      googleConfigured: this.isGoogleConfigured(),
      microsoftConfigured: this.isMicrosoftConfigured(),
      providers: links.map((l) => ({
        provider: l.provider,
        email: l.email ?? null,
        linkedAt: l.linkedAt.toISOString(),
        lastLoginAt: l.lastLoginAt ? l.lastLoginAt.toISOString() : null,
      })),
      hasPassword,
      canUnlinkGoogle,
      canUnlinkMicrosoft,
    };
  }

  async unlinkGoogle(userId: string): Promise<{ message: string }> {
    return this.unlinkProvider(userId, 'google', 'Google');
  }

  async unlinkMicrosoft(userId: string): Promise<{ message: string }> {
    return this.unlinkProvider(userId, 'microsoft', 'Microsoft');
  }

  async buildGoogleAuthorizeUrl(opts: {
    purpose: OAuthTransactionPurpose;
    userId?: string;
    returnPath?: string | null;
  }): Promise<string> {
    if (!this.isGoogleConfigured()) {
      throw new ServiceUnavailableException('Google login is not configured');
    }

    const client = await this.getGoogleClient();
    const scope =
      this.configService.get<string>('socialAuth.google.scope') ?? 'openid email profile';
    return this.buildAuthorizeUrl({
      provider: 'google',
      client,
      scope,
      purpose: opts.purpose,
      userId: opts.userId,
      returnPath: opts.returnPath,
      extraAuthParams: { prompt: 'select_account' },
    });
  }

  async buildMicrosoftAuthorizeUrl(opts: {
    purpose: OAuthTransactionPurpose;
    userId?: string;
    returnPath?: string | null;
  }): Promise<string> {
    if (!this.isMicrosoftConfigured()) {
      throw new ServiceUnavailableException('Microsoft login is not configured');
    }

    const client = await this.getMicrosoftClient();
    const scope =
      this.configService.get<string>('socialAuth.microsoft.scope') ??
      'openid email profile offline_access';
    return this.buildAuthorizeUrl({
      provider: 'microsoft',
      client,
      scope,
      purpose: opts.purpose,
      userId: opts.userId,
      returnPath: opts.returnPath,
      extraAuthParams: { prompt: 'select_account' },
    });
  }

  async handleGoogleCallback(
    query: Record<string, string | undefined>,
  ): Promise<SocialCallbackResult> {
    return this.handleProviderCallback('google', query);
  }

  async handleMicrosoftCallback(
    query: Record<string, string | undefined>,
  ): Promise<SocialCallbackResult> {
    return this.handleProviderCallback('microsoft', query);
  }

  frontendRedirectUrl(path: string, params?: Record<string, string>): string {
    const base = (
      this.configService.get<string>('app.frontendUrl') || 'http://localhost:3000'
    ).replace(/\/$/, '');
    const safePath = path.startsWith('/') && !path.startsWith('//') ? path : '/login';
    const url = new URL(safePath, `${base}/`);
    if (params) {
      for (const [k, v] of Object.entries(params)) {
        url.searchParams.set(k, v);
      }
    }
    return url.toString();
  }

  private async unlinkProvider(
    userId: string,
    provider: SocialProvider,
    label: string,
  ): Promise<{ message: string }> {
    const user = await this.usersService.findById(userId);
    if (!user || !user.isActive) throw new UnauthorizedException();
    if (isPlatformAdmin(user.role?.name)) {
      throw new BadRequestException('Social login is only for firm accounts.');
    }

    const link = await this.socialAccountRepo.findOne({
      where: { userId, provider },
    });
    if (!link) {
      throw new BadRequestException(`${label} is not linked to this account.`);
    }

    const otherCount = await this.socialAccountRepo.count({ where: { userId } });
    const hasPassword = user.hasPassword !== false;
    if (!hasPassword && otherCount <= 1) {
      throw new BadRequestException(
        `Set a password first (Forgot password on the login page), then you can unlink ${label}.`,
      );
    }

    await this.socialAccountRepo.softDelete(link.id);
    return { message: `${label} has been unlinked from your account.` };
  }

  private async buildAuthorizeUrl(opts: {
    provider: SocialProvider;
    client: Client;
    scope: string;
    purpose: OAuthTransactionPurpose;
    userId?: string;
    returnPath?: string | null;
    extraAuthParams?: Record<string, string>;
  }): Promise<string> {
    const codeVerifier = generators.codeVerifier();
    const codeChallenge = generators.codeChallenge(codeVerifier);
    const state = generators.state();
    const nonce = generators.nonce();
    const returnPath = this.sanitizeReturnPath(opts.returnPath, opts.purpose);

    const expiresAt = new Date(Date.now() + OAUTH_TTL_MS);
    await this.oauthTxRepo.save(
      this.oauthTxRepo.create({
        provider: opts.provider,
        purpose: opts.purpose,
        state,
        codeVerifier,
        nonce,
        returnPath,
        userId: opts.purpose === 'link' ? opts.userId : null,
        expiresAt,
      }),
    );

    return opts.client.authorizationUrl({
      scope: opts.scope,
      code_challenge: codeChallenge,
      code_challenge_method: 'S256',
      state,
      nonce,
      ...opts.extraAuthParams,
    });
  }

  private async handleProviderCallback(
    provider: SocialProvider,
    query: Record<string, string | undefined>,
  ): Promise<SocialCallbackResult> {
    const defaultReturn = '/login';
    if (query.error) {
      return {
        kind: 'error',
        code: query.error === 'access_denied' ? 'denied' : 'failed',
        returnPath: defaultReturn,
      };
    }

    const state = query.state;
    if (!state) {
      return { kind: 'error', code: 'invalid_state', returnPath: defaultReturn };
    }

    const tx = await this.oauthTxRepo.findOne({
      where: { state, provider, deletedAt: IsNull() },
    });
    if (!tx || tx.consumedAt || tx.expiresAt.getTime() < Date.now()) {
      return { kind: 'error', code: 'invalid_state', returnPath: defaultReturn };
    }

    const returnPath = tx.returnPath || (tx.purpose === 'link' ? '/settings' : '/dashboard');
    const configured =
      provider === 'google' ? this.isGoogleConfigured() : this.isMicrosoftConfigured();

    try {
      if (!configured) {
        return { kind: 'error', code: 'not_configured', returnPath: '/login' };
      }

      const client =
        provider === 'google' ? await this.getGoogleClient() : await this.getMicrosoftClient();
      const redirectUri =
        provider === 'google'
          ? this.configService.get<string>('socialAuth.google.redirectUri')!
          : this.configService.get<string>('socialAuth.microsoft.redirectUri')!;

      const search = new URLSearchParams();
      for (const [key, value] of Object.entries(query)) {
        if (typeof value === 'string') search.set(key, value);
      }
      const params = client.callbackParams(`?${search.toString()}`);

      const tokenSet: TokenSet = await client.callback(redirectUri, params, {
        code_verifier: tx.codeVerifier,
        state: tx.state,
        nonce: tx.nonce ?? undefined,
      });

      const identity =
        provider === 'google'
          ? this.parseGoogleIdentity(tokenSet)
          : this.parseMicrosoftIdentity(tokenSet);
      await this.consumeTx(tx);

      if (!identity) {
        return { kind: 'error', code: 'failed', returnPath: '/login' };
      }

      if (tx.purpose === 'link') {
        return this.completeSocialLink({
          userId: tx.userId,
          identity,
          returnPath,
        });
      }

      return this.completeSocialLogin({ identity, returnPath });
    } catch (err) {
      this.logger.warn(`${provider} callback failed: ${String(err)}`);
      try {
        await this.consumeTx(tx);
      } catch {
        /* ignore */
      }
      if (err instanceof ConflictException) {
        const msg = String(err.message || '');
        if (msg.includes('TRIAL_DOMAIN_USED') || msg.toLowerCase().includes('email domain')) {
          return { kind: 'error', code: 'trial_domain_used', returnPath: '/login' };
        }
        return { kind: 'error', code: 'conflict', returnPath: '/login' };
      }
      return { kind: 'error', code: 'failed', returnPath: tx.returnPath || '/login' };
    }
  }

  /**
   * Resolve order:
   * 1) existing social link by provider + subject
   * 2) existing firm user by verified email → link + sign in
   * 3) pending staff invite by email → create staff + link + sign in
   * 4) otherwise create new owner + firm + trial + link + sign in
   */
  private async completeSocialLogin(input: {
    identity: SocialIdentity;
    returnPath: string;
  }): Promise<SocialCallbackResult> {
    const { identity } = input;

    const existingLink = await this.socialAccountRepo.findOne({
      where: { provider: identity.provider, providerUserId: identity.sub },
      relations: ['user', 'user.role'],
    });
    if (existingLink) {
      const linkedUser =
        existingLink.user ?? (await this.usersService.findById(existingLink.userId));
      if (!linkedUser) {
        return { kind: 'error', code: 'inactive', returnPath: '/login' };
      }
      return this.finishFirmSession(linkedUser, identity, input.returnPath, {
        existingLinkId: existingLink.id,
      });
    }

    if (!identity.emailVerified) {
      return { kind: 'error', code: 'email_unverified', returnPath: '/login' };
    }

    const byEmail = await this.usersService.findByEmail(identity.email);
    if (byEmail) {
      if (isPlatformAdmin(byEmail.role?.name)) {
        return { kind: 'error', code: 'admin_not_allowed', returnPath: '/login' };
      }
      const linkError = await this.ensureSocialLinked(byEmail.id, identity);
      if (linkError) {
        return { kind: 'error', code: linkError, returnPath: '/login' };
      }
      return this.finishFirmSession(byEmail, identity, input.returnPath);
    }

    const staffUser = await this.teamService.acceptPendingInviteByEmail(identity.email);
    if (staffUser) {
      const linkError = await this.ensureSocialLinked(staffUser.id, identity);
      if (linkError) {
        return { kind: 'error', code: linkError, returnPath: '/login' };
      }
      return this.finishFirmSession(staffUser, identity, input.returnPath);
    }

    const owner = await this.createOwnerFromSocial(identity);
    const linkError = await this.ensureSocialLinked(owner.id, identity);
    if (linkError) {
      return { kind: 'error', code: linkError, returnPath: '/login' };
    }
    return this.finishFirmSession(owner, identity, input.returnPath, { isNewOwnerSignup: true });
  }

  private async createOwnerFromSocial(identity: SocialIdentity): Promise<User> {
    await this.billingService.assertTrialDomainAvailable(identity.email);

    const firmName =
      identity.firstName.trim().length > 0 ? `${identity.firstName.trim()}'s firm` : 'My firm';
    const contactName = `${identity.firstName} ${identity.lastName}`.trim() || identity.email;

    const role = await this.usersService.findOrCreateOwnerRole();
    const tenant = await this.tenantsService.create(firmName, {
      contactName,
      contactEmail: identity.email,
    });

    let trialTenant;
    try {
      trialTenant = await this.billingService.startTrialForNewTenant(tenant.id, identity.email);
    } catch (err) {
      this.logger.error(`${identity.provider} signup trial failed for ${identity.email}`, err);
      throw err;
    }

    const passwordHash = await hashPassword(crypto.randomBytes(32).toString('hex'));
    const user = await this.usersService.create({
      firstName: identity.firstName || 'User',
      lastName: identity.lastName || 'Account',
      firmName: tenant.firmName,
      email: identity.email,
      passwordHash,
      role,
      tenantId: tenant.id,
      permissions: OWNER_PERMISSIONS,
      isEmailVerified: true,
      hasPassword: false,
    });

    try {
      await this.mailService.sendWelcomeEmail(user.email, user.firstName, {
        trialEndsAt: trialTenant.trialEndsAt ?? undefined,
      });
    } catch (err: unknown) {
      this.logger.error(`Failed to send welcome email after ${identity.provider} signup`, err);
    }

    return (await this.usersService.findById(user.id)) ?? user;
  }

  private async finishFirmSession(
    user: User,
    identity: SocialIdentity,
    returnPath: string,
    opts?: { existingLinkId?: string; isNewOwnerSignup?: boolean },
  ): Promise<SocialCallbackResult> {
    if (!user.isActive) {
      return { kind: 'error', code: 'inactive', returnPath: '/login' };
    }
    if (isPlatformAdmin(user.role?.name)) {
      return { kind: 'error', code: 'admin_not_allowed', returnPath: '/login' };
    }

    if (user.tenantId) {
      const tenant = await this.tenantsService.findById(user.tenantId);
      if (!tenant || !tenant.isActive) {
        return { kind: 'error', code: 'deactivated_firm', returnPath: '/login' };
      }
    }

    const linkPatch = {
      lastLoginAt: new Date(),
      email: identity.email,
      issuer: identity.issuer,
      ...(identity.provider === 'microsoft' ? { microsoftTid: identity.microsoftTid ?? null } : {}),
    };

    const existingLinkId = opts?.existingLinkId;
    if (existingLinkId) {
      await this.socialAccountRepo.update(existingLinkId, linkPatch);
    } else {
      const link = await this.socialAccountRepo.findOne({
        where: { userId: user.id, provider: identity.provider },
      });
      if (link) {
        await this.socialAccountRepo.update(link.id, linkPatch);
      }
    }

    await this.usersService.updateLastLogin(user.id);

    if (user.mfaEnabled && user.totpSecret) {
      const mfaToken = this.jwtService.sign(
        { sub: user.id, email: user.email, tenantId: user.tenantId ?? '', type: 'mfa_challenge' },
        { expiresIn: '5m' },
      );
      return {
        kind: 'mfa',
        mfaToken,
        returnPath: '/mfa',
        isNewOwnerSignup: opts?.isNewOwnerSignup === true,
      };
    }

    const session = await this.authService.issueSession(user, false);
    const safeReturn =
      returnPath.startsWith('/login') || returnPath.startsWith('/register')
        ? '/dashboard'
        : returnPath;
    return {
      kind: 'session',
      accessToken: session.accessToken,
      refreshToken: session.refreshToken,
      returnPath: safeReturn,
      isNewOwnerSignup: opts?.isNewOwnerSignup === true,
    };
  }

  /** Link provider to user if needed. Returns error code or null on success. */
  private async ensureSocialLinked(
    userId: string,
    identity: SocialIdentity,
  ): Promise<string | null> {
    const bySub = await this.socialAccountRepo.findOne({
      where: { provider: identity.provider, providerUserId: identity.sub },
    });
    if (bySub && bySub.userId !== userId) {
      return 'already_linked_other';
    }

    const mine = await this.socialAccountRepo.findOne({
      where: { userId, provider: identity.provider },
    });
    if (mine && mine.providerUserId !== identity.sub) {
      return 'already_linked';
    }

    const patch = {
      lastLoginAt: new Date(),
      email: identity.email,
      issuer: identity.issuer,
      ...(identity.provider === 'microsoft' ? { microsoftTid: identity.microsoftTid ?? null } : {}),
    };

    if (!bySub && !mine) {
      await this.socialAccountRepo.save(
        this.socialAccountRepo.create({
          userId,
          provider: identity.provider,
          providerUserId: identity.sub,
          issuer: identity.issuer,
          email: identity.email,
          microsoftTid: identity.provider === 'microsoft' ? (identity.microsoftTid ?? null) : null,
          linkedAt: new Date(),
          lastLoginAt: new Date(),
        }),
      );
    } else if (mine) {
      await this.socialAccountRepo.update(mine.id, patch);
    } else if (bySub) {
      await this.socialAccountRepo.update(bySub.id, patch);
    }

    return null;
  }

  private parseGoogleIdentity(tokenSet: TokenSet): SocialIdentity | null {
    const claims = tokenSet.claims();
    const sub = claims.sub;
    if (!sub) return null;

    const emailRaw = typeof claims.email === 'string' ? claims.email.toLowerCase().trim() : '';
    if (!emailRaw) return null;

    const emailVerified = claims.email_verified === true;
    const { firstName, lastName } = this.parseNameClaims(claims);

    return {
      provider: 'google',
      sub,
      issuer: typeof claims.iss === 'string' ? claims.iss : GOOGLE_ISSUER,
      email: emailRaw,
      emailVerified,
      firstName,
      lastName,
    };
  }

  private parseMicrosoftIdentity(tokenSet: TokenSet): SocialIdentity | null {
    const claims = tokenSet.claims() as Record<string, unknown>;
    const oid = typeof claims.oid === 'string' ? claims.oid : null;
    const sub = oid || (typeof claims.sub === 'string' ? claims.sub : null);
    if (!sub) return null;

    const emailRaw = this.pickMicrosoftEmail(claims);
    if (!emailRaw) return null;

    // Entra usually only returns usable emails that are already verified.
    const verifiedFlag = claims.email_verified;
    const emailVerified =
      verifiedFlag === false || verifiedFlag === 'false' ? false : Boolean(emailRaw);

    const tid = typeof claims.tid === 'string' ? claims.tid : null;
    const tenant =
      this.configService.get<string>('socialAuth.microsoft.tenant')?.trim() || 'common';
    const defaultIssuer = `https://login.microsoftonline.com/${tid || tenant}/v2.0`;
    const { firstName, lastName } = this.parseNameClaims(claims);

    return {
      provider: 'microsoft',
      sub,
      issuer: typeof claims.iss === 'string' ? claims.iss : defaultIssuer,
      email: emailRaw,
      emailVerified,
      firstName,
      lastName,
      microsoftTid: tid,
    };
  }

  private pickMicrosoftEmail(claims: Record<string, unknown>): string {
    if (typeof claims.email === 'string' && claims.email.includes('@')) {
      return claims.email.toLowerCase().trim();
    }
    if (typeof claims.preferred_username === 'string' && claims.preferred_username.includes('@')) {
      return claims.preferred_username.toLowerCase().trim();
    }
    if (typeof claims.upn === 'string' && claims.upn.includes('@')) {
      return claims.upn.toLowerCase().trim();
    }
    return '';
  }

  private parseNameClaims(claims: Record<string, unknown>): {
    firstName: string;
    lastName: string;
  } {
    const given =
      typeof claims.given_name === 'string'
        ? claims.given_name.trim()
        : typeof claims.name === 'string'
          ? claims.name.trim().split(/\s+/)[0] || ''
          : '';
    const family =
      typeof claims.family_name === 'string'
        ? claims.family_name.trim()
        : typeof claims.name === 'string'
          ? claims.name.trim().split(/\s+/).slice(1).join(' ')
          : '';
    return {
      firstName: given || 'User',
      lastName: family || 'Account',
    };
  }

  private async completeSocialLink(input: {
    userId?: string | null;
    identity: SocialIdentity;
    returnPath: string;
  }): Promise<SocialCallbackResult> {
    if (!input.userId) {
      return { kind: 'error', code: 'failed', returnPath: '/login' };
    }

    const user = await this.usersService.findById(input.userId);
    if (!user || !user.isActive) {
      return { kind: 'error', code: 'inactive', returnPath: '/login' };
    }
    if (isPlatformAdmin(user.role?.name)) {
      return { kind: 'error', code: 'admin_not_allowed', returnPath: '/settings' };
    }

    const linkError = await this.ensureSocialLinked(user.id, {
      ...input.identity,
      email: input.identity.email || user.email,
    });
    if (linkError) {
      return { kind: 'error', code: linkError, returnPath: input.returnPath };
    }

    return { kind: 'linked', returnPath: input.returnPath };
  }

  private async consumeTx(tx: OAuthTransaction): Promise<void> {
    await this.oauthTxRepo.update(tx.id, { consumedAt: new Date() });
  }

  private sanitizeReturnPath(
    raw: string | null | undefined,
    purpose: OAuthTransactionPurpose,
  ): string {
    const fallback = purpose === 'link' ? '/settings?section=security' : '/dashboard';
    if (!raw || typeof raw !== 'string') return fallback;
    const trimmed = raw.trim();
    if (!trimmed.startsWith('/') || trimmed.startsWith('//') || trimmed.includes('://')) {
      return fallback;
    }
    if (trimmed.length > 512) return fallback;
    return trimmed;
  }

  private async getGoogleClient(): Promise<Client> {
    if (!this.googleClientPromise) {
      this.googleClientPromise = (async () => {
        const issuer = await Issuer.discover(GOOGLE_ISSUER);
        return new issuer.Client({
          client_id: this.configService.get<string>('socialAuth.google.clientId')!,
          client_secret: this.configService.get<string>('socialAuth.google.clientSecret')!,
          redirect_uris: [this.configService.get<string>('socialAuth.google.redirectUri')!],
          response_types: ['code'],
        });
      })().catch((err) => {
        this.googleClientPromise = null;
        throw err;
      });
    }
    return this.googleClientPromise;
  }

  private async getMicrosoftClient(): Promise<Client> {
    if (!this.microsoftClientPromise) {
      this.microsoftClientPromise = (async () => {
        const tenant =
          this.configService.get<string>('socialAuth.microsoft.tenant')?.trim() || 'common';
        const issuer = await Issuer.discover(`https://login.microsoftonline.com/${tenant}/v2.0`);
        return new issuer.Client({
          client_id: this.configService.get<string>('socialAuth.microsoft.clientId')!,
          client_secret: this.configService.get<string>('socialAuth.microsoft.clientSecret')!,
          redirect_uris: [this.configService.get<string>('socialAuth.microsoft.redirectUri')!],
          response_types: ['code'],
        });
      })().catch((err) => {
        this.microsoftClientPromise = null;
        throw err;
      });
    }
    return this.microsoftClientPromise;
  }
}
