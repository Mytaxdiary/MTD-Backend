import { Type } from 'class-transformer';
import { IsBoolean, IsInt, IsOptional, Max, Min } from 'class-validator';
import { ApiPropertyOptional } from '@nestjs/swagger';

export class UpdateChaseSettingsDto {
  @ApiPropertyOptional({ description: 'Turn automatic chase emails on or off for this firm.' })
  @IsOptional()
  @IsBoolean()
  autoChaseEnabled?: boolean;

  @ApiPropertyOptional({
    description: 'Days to wait before another automatic chase for the same period.',
    minimum: 1,
    maximum: 30,
    example: 7,
  })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(30)
  chaseFrequencyDays?: number;
}
