import { HttpException, HttpStatus } from '@nestjs/common';

export interface FieldError {
  field: string;
  code: string;
  message: string;
}

export class AppException extends HttpException {
  constructor(
    public readonly errorCode: string,
    message: string,
    status: HttpStatus,
    public readonly fields?: FieldError[],
  ) {
    super(
      fields && fields.length > 0
        ? { code: errorCode, message, fields }
        : { code: errorCode, message },
      status,
    );
  }
}
