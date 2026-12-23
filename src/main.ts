import { NestFactory } from '@nestjs/core';
import { ValidationPipe, Logger } from '@nestjs/common';
import { SwaggerModule, DocumentBuilder } from '@nestjs/swagger';
import { ConfigService } from '@nestjs/config';
import helmet from 'helmet';
// eslint-disable-next-line @typescript-eslint/no-require-imports
const cookieParser = require('cookie-parser');
import { AppModule } from './app.module';
import { ResponseInterceptor } from './common/interceptors/response.interceptor';
import {
  API_PREFIX,
  SWAGGER_TITLE,
  SWAGGER_DESCRIPTION,
  SWAGGER_VERSION,
  SWAGGER_PATH,
} from './common/constants';

async function bootstrap() {
  const logger = new Logger('Bootstrap');
  // rawBody required for Stripe webhook signature verification
  const app = await NestFactory.create(AppModule, { rawBody: true });

  const configService = app.get(ConfigService);
  const port = configService.get<number>('app.port') ?? 3500;
  const frontendUrl = configService.get<string>('app.frontendUrl');
  const corsExtraOrigins = (configService.get<string>('app.corsExtraOrigins') ?? '')
    .split(',')
    .map((origin) => origin.trim())
    .filter(Boolean);
  const nodeEnv = configService.get<string>('app.env') ?? 'development';

  // Cookie parsing (required for httpOnly cookie-based auth)
  app.use(cookieParser());

  // Security
  app.use(helmet());

  // CORS
  const allowedOrigins =
    nodeEnv === 'production'
      ? [...new Set([frontendUrl, ...corsExtraOrigins].filter(Boolean))]
      : true;

  app.enableCors({
    origin: allowedOrigins,
    methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
    allowedHeaders: ['Content-Type', 'Authorization', 'X-Hmrc-Fraud-Context'],
    credentials: true,
  });

  // Global prefix
  app.setGlobalPrefix(API_PREFIX);

  // Global validation pipe
  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      forbidNonWhitelisted: true,
      transform: true,
      transformOptions: {
        enableImplicitConversion: true,
      },
    }),
  );

  // Global exception filter is registered via APP_FILTER in AppModule (needs DI).

  // Global response interceptor
  app.useGlobalInterceptors(new ResponseInterceptor());

  // Swagger
  if (nodeEnv !== 'production') {
    const swaggerConfig = new DocumentBuilder()
      .setTitle(SWAGGER_TITLE)
      .setDescription(SWAGGER_DESCRIPTION)
      .setVersion(SWAGGER_VERSION)
      .addBearerAuth({ type: 'http', scheme: 'bearer', bearerFormat: 'JWT' }, 'access-token')
      .build();

    const document = SwaggerModule.createDocument(app, swaggerConfig);
    SwaggerModule.setup(SWAGGER_PATH, app, document, {
      swaggerOptions: { persistAuthorization: true },
    });

    logger.log(`Swagger docs: http://localhost:${port}/${SWAGGER_PATH}`);
  }

  await app.listen(port);
  logger.log(`Application running on http://localhost:${port}/${API_PREFIX}`);
  logger.log(`Environment: ${nodeEnv}`);
}

bootstrap();
