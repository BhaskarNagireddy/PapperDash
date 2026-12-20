import { Module } from '@nestjs/common';
import { IdentityModule } from '../identity/index.js';
import { OrdersModule } from '../orders/index.js';
import { NotificationsService } from './notifications.service.js';

@Module({
  imports: [IdentityModule, OrdersModule],
  providers: [NotificationsService],
  exports: [NotificationsService],
})
export class NotificationsModule {}
