import { Body, Controller, Get, HttpCode, Param, Post, Query, UseGuards } from '@nestjs/common';
import { AdminOrderTransitionInput, CreateOrderInput, CreatePhotoOrderInput, ORDER_STATES, type CurrentUser as CurrentUserT, type OrderState } from '@papperdash/contracts';
import { ZodPipe } from '../../platform/validation.js';
import { CurrentStation, StationGuard, CurrentUser, Roles, RolesGuard, SessionGuard } from '../identity/index.js';
import { OrdersService } from './orders.service.js';

@Controller('orders')
@UseGuards(SessionGuard)
export class OrdersController {
  constructor(private readonly orders: OrdersService) {}

  @Post()
  create(@CurrentUser() user: CurrentUserT, @Body(new ZodPipe(CreateOrderInput)) body: CreateOrderInput) {
    return this.orders.create(user, body);
  }

  @Post(':id/simulator/open')
  @UseGuards(StationGuard)
  @HttpCode(200)
  openDoor(@CurrentUser() user: CurrentUserT, @CurrentStation() station: string, @Param('id') id: string) {
    return this.orders.simulateDoor(user, station, id);
  }

  @Post(':id/simulator/close')
  @UseGuards(StationGuard)
  @HttpCode(200)
  closeDoor(@CurrentUser() user: CurrentUserT, @CurrentStation() station: string, @Param('id') id: string, @Body('nonce') nonce: unknown) {
    return this.orders.simulateDoor(user, station, id, typeof nonce === 'string' ? nonce : '');
  }

  @Post('photo')
  createPhoto(@CurrentUser() user: CurrentUserT, @Body(new ZodPipe(CreatePhotoOrderInput)) body: CreatePhotoOrderInput) {
    return this.orders.createPhoto(user, body);
  }

  @Post('photo/quote')
  @HttpCode(200)
  quotePhoto(@CurrentUser() user: CurrentUserT, @Body(new ZodPipe(CreatePhotoOrderInput)) body: CreatePhotoOrderInput) {
    return this.orders.quotePhoto(user, body);
  }

  /** The price before ordering, from the uploaded document's real page count. */
  @Post('quote')
  @HttpCode(200)
  quote(@CurrentUser() user: CurrentUserT, @Body(new ZodPipe(CreateOrderInput)) body: CreateOrderInput) {
    return this.orders.quote(user, body);
  }

  @Get()
  async list(@CurrentUser() user: CurrentUserT) {
    return { orders: await this.orders.listForCustomer(user.id) };
  }

  @Get(':id')
  get(@CurrentUser() user: CurrentUserT, @Param('id') id: string) {
    return this.orders.getForUser(user, id);
  }

  @Post(':id/cancel')
  @HttpCode(200)
  cancel(@CurrentUser() user: CurrentUserT, @Param('id') id: string) {
    return this.orders.cancelByCustomer(user, id);
  }

  /** Support and admin: full state history for investigating an order. */
  @Get(':id/history')
  @UseGuards(RolesGuard)
  @Roles('support', 'admin')
  async history(@Param('id') id: string) {
    return { history: await this.orders.history(id) };
  }
}

/** Staff/admin order list for the admin console. Role-gated; customers never see other orders. */
@Controller('admin/orders')
@UseGuards(SessionGuard, RolesGuard)
@Roles('support', 'admin')
export class AdminOrdersController {
  constructor(private readonly orders: OrdersService) {}

  @Get()
  async list(@Query('state') state?: string) {
    const filter = ORDER_STATES.includes(state as OrderState) ? (state as OrderState) : undefined;
    return { orders: await this.orders.listForStaff(filter) };
  }

  /** Order detail with its audit history, for investigating one order. */
  @Get(':id')
  detail(@CurrentUser() user: CurrentUserT, @Param('id') id: string) {
    return this.orders.detailForStaff(user, id);
  }

  /**
   * Move an order along the state machine (e.g. clear a jam: Failed -> Queued, or hand a stuck order to
   * support). A reason is required and audited; money states are refused — refunds go through
   * POST /admin/orders/:orderId/refunds.
   */
  @Post(':id/transition')
  @HttpCode(200)
  transition(@CurrentUser() user: CurrentUserT, @Param('id') id: string, @Body(new ZodPipe(AdminOrderTransitionInput)) body: AdminOrderTransitionInput) {
    return this.orders.transitionByStaff(user, id, body);
  }
}
