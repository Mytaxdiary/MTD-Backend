import { IsEmail, IsOptional, IsString } from 'class-validator';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';

export class ForgotPasswordDto {
  @ApiProperty({ example: 'jane@walkerco.co.uk' })
  @IsEmail()
  email: string;

  @ApiPropertyOptional({
    description: 'Cloudflare Turnstile token (required when CAPTCHA is enabled)',
  })
  @IsOptional()
  @IsString()
  captchaToken?: string;
}
