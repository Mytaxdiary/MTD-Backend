import { IsIn } from 'class-validator';
import { ApiProperty } from '@nestjs/swagger';

export class UpdateChaseModeDto {
  @ApiProperty({ enum: ['auto', 'manual'], example: 'manual' })
  @IsIn(['auto', 'manual'])
  chaseMode: 'auto' | 'manual';
}
