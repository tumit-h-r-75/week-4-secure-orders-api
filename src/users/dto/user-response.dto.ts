import { ApiProperty } from '@nestjs/swagger';
import { Role } from '../../generated/prisma/client.js';

export class ProfileResponseDto {
  @ApiProperty({ example: '+8801700000000', nullable: true, type: String })
  phone: string | null;

  @ApiProperty({
    example: 'House 12, Road 5, Dhanmondi, Dhaka',
    nullable: true,
    type: String,
  })
  address: string | null;
}

export class UserResponseDto {
  @ApiProperty({ example: 1 })
  id: number;

  @ApiProperty({ example: 'rahim@example.com' })
  email: string;

  @ApiProperty({ example: 'Rahim Uddin' })
  name: string;

  @ApiProperty({ enum: Role, example: Role.CUSTOMER })
  role: Role;

  @ApiProperty({ type: ProfileResponseDto, nullable: true })
  profile: ProfileResponseDto | null;

  @ApiProperty({ example: '2026-12-17T09:00:00.000Z' })
  createdAt: Date;
}

export class UserPageDto {
  @ApiProperty({ type: [UserResponseDto] })
  items: UserResponseDto[];

  @ApiProperty({ example: 1 }) page: number;
  @ApiProperty({ example: 20 }) limit: number;
  @ApiProperty({ example: 200 }) total: number;
  @ApiProperty({ example: true }) hasNext: boolean;
}
