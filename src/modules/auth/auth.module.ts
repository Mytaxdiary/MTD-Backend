import { Module } from '@nestjs/common';
import { JwtModule } from '@nestjs/jwt';
import { PassportModule } from '@nestjs/passport';
import { TypeOrmModule } from '@nestjs/typeorm';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { AuthController } from './auth.controller';
import { SocialAuthController } from './social-auth.controller';
import { AuthService } from './auth.service';
import { SocialAuthService } from './social-auth.service';
import { TurnstileService } from './turnstile.service';
import { TokenCleanupService } from './token-cleanup.service';
import { JwtStrategy } from './strategies/jwt.strategy';
import { JwtAuthGuard } from './guards/jwt-auth.guard';
import { RefreshToken } from './entities/refresh-token.entity';
import { PasswordResetToken } from './entities/password-reset-token.entity';
import { EmailVerificationToken } from './entities/email-verification-token.entity';
import { UserSocialAccount } from './entities/user-social-account.entity';
import { OAuthTransaction } from './entities/oauth-transaction.entity';
import { User } from '../users/entities/user.entity';
import { UsersModule } from '../users/users.module';
import { TenantsModule } from '../tenants/tenants.module';
import { MailModule } from '../mail/mail.module';
import { TeamModule } from '../team/team.module';
import { BillingModule } from '../billing/billing.module';
import { EmailConnectionsModule } from '../email-connections/email-connections.module';
import { requireJwtSecret } from '../../config/require-jwt-secret';

@Module({
  imports: [
    TypeOrmModule.forFeature([
      RefreshToken,
      PasswordResetToken,
      EmailVerificationToken,
      UserSocialAccount,
      OAuthTransaction,
      User,
    ]),
    PassportModule.register({ defaultStrategy: 'jwt' }),
    JwtModule.registerAsync({
      imports: [ConfigModule],
      inject: [ConfigService],
      useFactory: (config: ConfigService) => ({
        secret: requireJwtSecret(config),
        signOptions: {
          // eslint-disable-next-line @typescript-eslint/no-explicit-any
          expiresIn: (config.get<string>('auth.jwtExpiresIn') ?? '15m') as any,
        },
      }),
    }),
    UsersModule,
    TenantsModule,
    MailModule,
    TeamModule,
    BillingModule,
    EmailConnectionsModule,
  ],
  controllers: [AuthController, SocialAuthController],
  providers: [
    AuthService,
    SocialAuthService,
    TurnstileService,
    TokenCleanupService,
    JwtStrategy,
    JwtAuthGuard,
  ],
  exports: [AuthService, JwtAuthGuard],
})
export class AuthModule {}
