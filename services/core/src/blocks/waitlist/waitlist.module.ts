import { Module } from '@nestjs/common';
import { IdentityModule } from '../identity/index.js';
import { AdminWaitlistController, WaitlistController } from './waitlist.controller.js';
import { WaitlistService } from './waitlist.service.js';

@Module({
  imports: [IdentityModule],
  controllers: [WaitlistController, AdminWaitlistController],
  providers: [WaitlistService],
})
export class WaitlistModule {}
