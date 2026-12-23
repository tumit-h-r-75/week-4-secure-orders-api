import {
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  ParseIntPipe,
  Query,
} from '@nestjs/common';
import {
  ApiForbiddenResponse,
  ApiNoContentResponse,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
  ApiBearerAuth,
} from '@nestjs/swagger';
import { RequirePermissions } from '../auth/decorators.js';
import { ErrorResponseDto } from '../common/dto/error-response.dto.js';
import { PageQueryDto } from '../common/pagination.js';
import { UserPageDto, UserResponseDto } from './dto/user-response.dto.js';
import { UsersService } from './users.service.js';

// New customers sign up through POST /v1/auth/register now, so there is
// no POST /users any more.
@ApiTags('users')
@ApiBearerAuth()
@RequirePermissions('users:read') // the whole controller is admin only
@ApiForbiddenResponse({ type: ErrorResponseDto, description: 'Admins only' })
@Controller('users')
export class UsersController {
  constructor(private readonly users: UsersService) {}

  @Get()
  @ApiOperation({ summary: 'List users, newest id last (admin)' })
  @ApiOkResponse({ type: UserPageDto })
  list(@Query() query: PageQueryDto) {
    return this.users.list(query.page, query.limit);
  }

  @Get(':id')
  @ApiOperation({ summary: 'Get one user (admin)' })
  @ApiOkResponse({ type: UserResponseDto })
  @ApiNotFoundResponse({ type: ErrorResponseDto })
  findOne(@Param('id', ParseIntPipe) id: number) {
    return this.users.findOne(id);
  }

  @Delete(':id')
  @RequirePermissions('users:delete')
  @HttpCode(204)
  @ApiOperation({ summary: 'Soft delete a user (admin, sets deletedAt)' })
  @ApiNoContentResponse()
  @ApiNotFoundResponse({ type: ErrorResponseDto })
  remove(@Param('id', ParseIntPipe) id: number) {
    return this.users.remove(id);
  }
}
