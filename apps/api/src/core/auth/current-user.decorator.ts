import {
  createParamDecorator,
  ExecutionContext,
  UnauthorizedException,
} from '@nestjs/common';

export const CurrentUser = createParamDecorator(
  (_data: unknown, context: ExecutionContext): string => {
    const req = context
      .switchToHttp()
      .getRequest<{ userEmail?: string | null }>();
    if (!req.userEmail) {
      throw new UnauthorizedException('Missing user email');
    }
    return req.userEmail;
  },
);
