import { BadRequestException, Body, Controller, Get, NotFoundException, Param, ParseUUIDPipe, Post, Res, UploadedFile, UseGuards, UseInterceptors } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { Response } from 'express';
import { memoryStorage } from 'multer';
import { Permissions } from '../access-control/permissions.decorator';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { RolesGuard } from '../auth/guards/roles.guard';
import { JwtUser } from '../auth/types/jwt-user.interface';
import { BUSINESS_HOURS_HANDLER } from './business-hours';
import { HOURS_FILE_LIMIT } from './special-hours';
import { HoursReviewService } from './special-hours-review.service';
import { TaskValidationService } from './task-validation.service';
import { SpecialHoursService } from './special-hours.service';

const upload = FileInterceptor('file', {storage:memoryStorage(), limits:{fileSize:HOURS_FILE_LIMIT, files:1, fields:1, fieldSize:512}});

@Controller('tasks/special-hours/:taskTypeId')
@UseGuards(JwtAuthGuard, RolesGuard)
@Permissions('tasks.create')
export class SpecialHoursController {
  constructor(private readonly hours: SpecialHoursService, private readonly reviews: HoursReviewService,
    private readonly validation: TaskValidationService) {}

  private async checkScheduleAccess(type:string,user:JwtUser) {
    const task = await this.validation.assertTaskTypeAccess(type,user);
    if (!task.stepDefinitions.some(s=>s.handler?.name===BUSINESS_HOURS_HANDLER)) {
      throw new BadRequestException('Select a business hours task.');
    }
  }

  @Get('guide/:lang')
  async guide(@Param('taskTypeId', ParseUUIDPipe) type: string, @Param('lang') lang: string,
    @CurrentUser() user: JwtUser, @Res() response: Response) {
    const task = await this.validation.assertTaskTypeAccess(type, user);
    const handlers = [BUSINESS_HOURS_HANDLER, 'schedule_update_dates', 'schedule_update_permanent'];
    if (!task.stepDefinitions.some(s => s.handler && handlers.includes(s.handler.name))) {
      throw new NotFoundException();
    }
    const name = lang === 'en' ? 'Tequila-Business-Hours-Guide.pdf'
      : lang === 'es' ? 'Tequila-Guia-de-horarios.pdf' : null;
    if (!name) throw new NotFoundException();
    const bytes = await readFile(join(process.cwd(), 'uploads', '.hours-examples', name))
      .catch(() => { throw new NotFoundException('Guide unavailable.'); });
    response.setHeader('Cache-Control', 'private, no-store');
    response.setHeader('X-Content-Type-Options', 'nosniff');
    response.attachment(name).send(bytes);
  }

  @Get('reviews')
  async list(@Param('taskTypeId',ParseUUIDPipe) type:string, @CurrentUser() user:JwtUser, @Res() response:Response) {
    await this.checkScheduleAccess(type,user);
    response.setHeader('Cache-Control','private, no-store');
    response.json(await this.reviews.list(type,user));
  }

  @Get('reviews/:id')
  async original(@Param('taskTypeId',ParseUUIDPipe) type:string, @Param('id') id:string,
    @CurrentUser() user:JwtUser, @Res() response:Response) {
    await this.checkScheduleAccess(type,user);
    const {name,bytes} = await this.reviews.download(id,type,user);
    response.setHeader('Cache-Control','private, no-store');
    response.setHeader('X-Content-Type-Options','nosniff');
    response.attachment(name).send(bytes);
  }

  @Get('examples')
  async examples(@Param('taskTypeId',ParseUUIDPipe) type:string,@CurrentUser() user:JwtUser,@Res() response:Response) {
    const examples=await this.hours.examples(type,user);
    response.setHeader('Cache-Control','private, no-store');
    response.json(examples.map(({key,label})=>({key,label})));
  }

  @Get('examples/:key')
  async example(@Param('taskTypeId',ParseUUIDPipe) type:string,@Param('key') key:string,
    @CurrentUser() user:JwtUser,@Res() response:Response) {
    const bytes=await this.hours.example(type,user,key);
    response.setHeader('Cache-Control','private, no-store');
    response.setHeader('X-Content-Type-Options','nosniff');
    response.attachment('Tequila-Example-'+key+'.xlsx').send(bytes);
  }

  @Get('template')
  async template(@Param('taskTypeId',ParseUUIDPipe) type:string,@CurrentUser() user:JwtUser,@Res() response:Response) {
    const buffer=await this.hours.template(type,user);
    response.setHeader('Cache-Control','private, no-store');
    response.attachment('Tequila-Business-Hours.xlsx').send(buffer);
  }

  @Post('preview')
  @UseInterceptors(upload)
  async preview(@Param('taskTypeId',ParseUUIDPipe) type: string, @CurrentUser() user: JwtUser,
    @UploadedFile() file: Express.Multer.File) {
    const plan = await this.hours.preview(type,user,file);
    if (!plan.errors && plan.groups.length) await this.reviews.save(type,user,plan.weekly?(plan.special?'Weekly and special':'Weekly'):'Special dates',file.originalname,file.buffer);
    return plan;
  }

  @Post('confirm')
  @UseInterceptors(upload)
  confirm(@Param('taskTypeId',ParseUUIDPipe) type: string, @CurrentUser() user: JwtUser,
    @UploadedFile() file: Express.Multer.File, @Body('confirmation') confirmation: string) {
    return this.hours.confirm(type,user,file,confirmation);
  }
}
