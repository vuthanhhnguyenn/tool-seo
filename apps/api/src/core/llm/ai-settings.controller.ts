import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Patch,
  Post,
  Put,
  UseGuards,
} from '@nestjs/common';
import {
  AiProviderIdSchema,
  CreateAiProviderSchema,
  TestAiModelSchema,
  UpdateAiProviderSchema,
  UpdateAiRouteSchema,
} from '@seo/shared';
import { AdminGuard } from '../auth/admin.guard';
import { CurrentUser } from '../auth/current-user.decorator';
import { parse } from '../common/parse';
import { AiSettingsService } from './ai-settings.service';

@Controller('ai-settings')
@UseGuards(AdminGuard)
export class AiSettingsController {
  constructor(private readonly settings: AiSettingsService) {}

  @Get()
  get() {
    return this.settings.get();
  }

  @Post('providers')
  create(@Body() body: unknown, @CurrentUser() user: string) {
    return this.settings.create(parse(CreateAiProviderSchema, body), user);
  }

  @Patch('providers/:id')
  update(
    @Param('id') id: string,
    @Body() body: unknown,
    @CurrentUser() user: string,
  ) {
    return this.settings.update(
      parse(AiProviderIdSchema, id),
      parse(UpdateAiProviderSchema, body),
      user,
    );
  }

  @Delete('providers/:id')
  remove(@Param('id') id: string) {
    return this.settings.remove(parse(AiProviderIdSchema, id));
  }

  @Post('providers/:id/models')
  async models(@Param('id') id: string) {
    return {
      models: await this.settings.listModels(parse(AiProviderIdSchema, id)),
    };
  }

  @Post('providers/:id/test')
  test(@Param('id') id: string, @Body() body: unknown) {
    return this.settings.test(
      parse(AiProviderIdSchema, id),
      parse(TestAiModelSchema, body).model,
    );
  }

  @Put('routes/:feature')
  route(@Param('feature') feature: string, @Body() body: unknown) {
    return this.settings.setRoute(
      feature,
      parse(UpdateAiRouteSchema, body).models,
    );
  }
}
