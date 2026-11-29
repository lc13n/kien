import { Injectable, Module, type OnModuleInit } from '@nestjs/common';
import { JobService } from '@san/nest-common';
import {
  AdminRecommendationsController,
  RecommendationsController,
} from './recommendations.controller';
import { RecommendationsService } from './recommendations.service';

/** Tên job tính lại gợi ý */
export const REBUILD_JOB = 'recommendations-rebuild';

/** Job đêm: 3 giờ sáng giờ Việt Nam tính lại số bán gần đây và bảng "mua cùng" (nhiều pod vẫn chỉ một pod chạy) */
@Injectable()
export class RecommendationJobs implements OnModuleInit {
  constructor(
    private readonly jobs: JobService,
    private readonly recs: RecommendationsService,
  ) {}

  onModuleInit(): void {
    this.jobs.define(REBUILD_JOB, { cron: '0 3 * * *' }, async () => {
      await this.recs.rebuild();
    });
  }
}

/** Gợi ý sản phẩm (P7: REC-01 đến REC-05) */
@Module({
  controllers: [RecommendationsController, AdminRecommendationsController],
  providers: [RecommendationsService, RecommendationJobs],
})
export class RecommendationsModule {}
