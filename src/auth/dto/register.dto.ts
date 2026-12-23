import { ApiProperty } from '@nestjs/swagger';
import { IsEmail, IsString, Length, MaxLength } from 'class-validator';

export class RegisterDto {
  @ApiProperty({ example: 'rahim@example.com' })
  @IsEmail()
  @MaxLength(254)
  email: string;

  @ApiProperty({ example: 'Rahim Uddin' })
  @IsString()
  @Length(2, 100)
  name: string;

  // bcrypt ignores everything after 72 bytes, so longer ones are refused
  // instead of being silently cut.
  @ApiProperty({
    example: 'my long passphrase 2026',
    minLength: 10,
    maxLength: 72,
  })
  @IsString()
  @Length(10, 72)
  password: string;
}
