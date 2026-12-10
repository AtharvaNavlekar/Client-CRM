import express from 'express';

// Standardized error taxonomy
export type ErrorCategory =
  | 'VALIDATION_ERROR'
  | 'AUTHENTICATION_ERROR'
  | 'AUTHORIZATION_ERROR'
  | 'COMPLIANCE_ERROR'
  | 'NOT_FOUND'
  | 'CONFLICT'
  | 'CONCURRENCY_CONFLICT'
  | 'DUPLICATE_PRODUCT_CODE'
  | 'RATE_LIMITED'
  | 'RATE_LIMIT_STORE_UNAVAILABLE'
  | 'JOB_QUEUE_UNAVAILABLE'
  | 'STAGE_IN_USE'
  | 'INVALID_CUSTOM_FIELDS'
  | 'INVALID_CUSTOM_FIELD_VALUES'
  | 'INVALID_CUSTOM_FIELD'
  | 'INVALID_PIPELINE_STAGES'
  | 'INVALID_ROLE_PERMISSIONS'
  | 'FORBIDDEN_ROLE_MODIFICATION'
  | 'FORBIDDEN_SCOPE_ESCALATION'
  | 'FORBIDDEN_PRIVILEGE_ESCALATION'
  | 'NO_TENANT_SCOPE'
  | 'DEPENDENCY_ERROR'
  | 'TIMEOUT'
  | 'DATABASE_ERROR'
  | 'QUEUE_ERROR'
  | 'AI_PROVIDER_ERROR'
  | 'INTERNAL_ERROR';

export class AppError extends Error {
  public currentVersion?: number;

  constructor(
    public category: ErrorCategory,
    public statusCode: number,
    public message: string,
    public isOperational = true
  ) {
    super(message);
    Object.setPrototypeOf(this, new.target.prototype);
  }
}

export function globalErrorHandler(err: any, req: express.Request, res: express.Response, next: express.NextFunction) {
  let statusCode = 500;
  let category: ErrorCategory = 'INTERNAL_ERROR';
  let message = 'An unexpected error occurred';

  if (err instanceof AppError) {
    statusCode = err.statusCode;
    category = err.category;
    message = err.message;
  } else if (err.type === 'entity.parse.failed') {
    statusCode = 400;
    category = 'VALIDATION_ERROR';
    message = 'Invalid JSON payload';
  } else if (err.type === 'entity.too.large') {
    statusCode = 413; category = 'VALIDATION_ERROR'; message = 'Request body exceeds limits';
  } else if (err.type === 'encoding.unsupported' || err.type === 'charset.unsupported') {
    statusCode = 415; category = 'VALIDATION_ERROR'; message = 'Unsupported request encoding';
  } else if (err.code === '23505' || err.cause?.code === '23505') { // Postgres unique violation
    statusCode = 409;
    category = 'CONFLICT';
    message = 'Resource already exists';
  } else if (err.code === '23503' || err.cause?.code === '23503') { // Postgres foreign key violation
    statusCode = 400;
    category = 'VALIDATION_ERROR';
    message = 'Referenced resource does not exist';
  } else {
    if (req.log) {
      req.log.error('Unhandled Rejection/Exception', err, { errorCategory: category });
    } else {
      console.error('Unhandled Exception outside request context:', category);
    }
  }

  // Ensure unexpected 500+ errors never leak internals while keeping safe operational 503 messages
  if (statusCode >= 500 && !(err instanceof AppError && err.isOperational && statusCode === 503)) {
    message = 'An unexpected internal error occurred';
  }

  const requestId =
    (req as any).requestId ||
    req.securityContext?.requestId ||
    (req.headers['x-request-id'] as string) ||
    ('req-' + Math.random().toString(36).substring(2, 12));

  const errorResponse: Record<string, any> = {
    code: category,
    error: {
      code: category,
      message,
      requestId
    }
  };

  if (err instanceof AppError && err.currentVersion !== undefined) {
    errorResponse.currentVersion = err.currentVersion;
  }

  if (category === 'RATE_LIMIT_STORE_UNAVAILABLE' && !res.getHeader('Retry-After')) {
    res.setHeader('Retry-After', '5');
  }

  res.status(statusCode).json(errorResponse);
}
