import { HttpStatus, Injectable, PipeTransform } from '@nestjs/common';
import { ZodSchema } from 'zod';
import { AppException, FieldError } from '../errors/app.exception';

@Injectable()
export class ZodValidationPipe<T> implements PipeTransform<unknown, T> {
  constructor(private readonly schema: ZodSchema<T>) {}

  transform(value: unknown): T {
    const result = this.schema.safeParse(value);
    if (!result.success) {
      const fields: FieldError[] = result.error.issues.map((issue) => ({
        field: issue.path.join('.') || '_root',
        code: issue.code.toUpperCase(),
        message: issue.message,
      }));
      throw new AppException(
        'VALIDATION_ERROR',
        'Dados inválidos. Verifique os campos destacados.',
        HttpStatus.UNPROCESSABLE_ENTITY,
        fields,
      );
    }
    return result.data;
  }
}
