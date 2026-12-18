export class DomainError extends Error {
  constructor(
    message: string,
    public readonly statusCode: number,
    public readonly code: string,
  ) {
    super(message);
    this.name = 'DomainError';
  }
}

export class ValidationError extends DomainError {
  constructor(message: string) { super(message, 422, 'validation_error'); }
}
export class NotFoundError extends DomainError {
  constructor(message = 'resource not found') { super(message, 404, 'not_found'); }
}
export class ConflictError extends DomainError {
  constructor(message: string) { super(message, 409, 'conflict'); }
}
export class ForbiddenError extends DomainError {
  constructor(message = 'forbidden') { super(message, 403, 'forbidden'); }
}
export class UnauthorizedError extends DomainError {
  constructor(message = 'authentication required') { super(message, 401, 'unauthorized'); }
}
export class RateLimitError extends DomainError {
  constructor(message = 'too many requests') { super(message, 429, 'rate_limited'); }
}
export class PayloadTooLargeError extends DomainError {
  constructor(message = 'payload too large') { super(message, 413, 'payload_too_large'); }
}
