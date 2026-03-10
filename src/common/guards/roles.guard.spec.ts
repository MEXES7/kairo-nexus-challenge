import { Test } from '@nestjs/testing';
import { Reflector } from '@nestjs/core';
import { ForbiddenException } from '@nestjs/common';
import { UserRole } from '@prisma/client';
import { RolesGuard } from './roles.guard';

const createMockContext = (user: any) => ({
  switchToHttp: () => ({
    getRequest: () => ({ user }),
  }),
  getHandler: () => ({}),
  getClass: () => ({}),
});

describe('RolesGuard', () => {
  let guard: RolesGuard;
  let reflector: Reflector;

  beforeEach(async () => {
    const module = await Test.createTestingModule({
      providers: [RolesGuard, Reflector],
    }).compile();

    guard = module.get<RolesGuard>(RolesGuard);
    reflector = module.get<Reflector>(Reflector);
  });

  it('allows access when no roles are required', () => {
    jest.spyOn(reflector, 'getAllAndOverride').mockReturnValue(null);
    const ctx = createMockContext({ role: UserRole.APPLICANT }) as any;
    expect(guard.canActivate(ctx)).toBe(true);
  });

  it('allows COMPANY user when COMPANY role is required', () => {
    jest
      .spyOn(reflector, 'getAllAndOverride')
      .mockReturnValue([UserRole.COMPANY]);
    const ctx = createMockContext({ role: UserRole.COMPANY }) as any;
    expect(guard.canActivate(ctx)).toBe(true);
  });

  it('allows ADMIN user when COMPANY or ADMIN role is required', () => {
    jest
      .spyOn(reflector, 'getAllAndOverride')
      .mockReturnValue([UserRole.COMPANY, UserRole.ADMIN]);
    const ctx = createMockContext({ role: UserRole.ADMIN }) as any;
    expect(guard.canActivate(ctx)).toBe(true);
  });

  it('throws ForbiddenException for APPLICANT when privileged role is required', () => {
    jest
      .spyOn(reflector, 'getAllAndOverride')
      .mockReturnValue([UserRole.COMPANY]);
    const ctx = createMockContext({ role: UserRole.APPLICANT }) as any;
    expect(() => guard.canActivate(ctx)).toThrow(ForbiddenException);
  });

  it('throws ForbiddenException when no user on request', () => {
    jest
      .spyOn(reflector, 'getAllAndOverride')
      .mockReturnValue([UserRole.COMPANY]);
    const ctx = createMockContext(null) as any;
    expect(() => guard.canActivate(ctx)).toThrow(ForbiddenException);
  });
});
