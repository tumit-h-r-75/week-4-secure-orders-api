import type { Request } from 'express';
import type { Role } from '../generated/prisma/client.js';

/** What the JWT guard puts on the request after checking the access token. */
export interface AuthUser {
  id: number;
  role: Role;
}

export type AuthedRequest = Request & { user?: AuthUser };

/** Claims inside the access token. sub has to be a string in a JWT. */
export interface AccessTokenPayload {
  sub: string;
  role: Role;
}
