import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  Get,
  Param,
  ParseUUIDPipe,
  Post,
  Put,
  Req,
  UploadedFile,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsBoolean,
  IsIn,
  IsInt,
  IsNumber,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
  MinLength,
  ValidateNested,
} from 'class-validator';
import * as crypto from 'crypto';
import * as fs from 'fs';
import * as path from 'path';
import { AuthenticatedRequest, JwtAuthGuard, Roles } from '../auth/auth.guard';
import { QuizzesService } from './quizzes.service';

class CreateQuizDto {
  @IsString()
  @MinLength(2)
  @MaxLength(200)
  title!: string;

  @IsOptional()
  @IsString()
  @MaxLength(1000)
  description?: string;

  @IsOptional()
  @IsNumber()
  @Min(0.1)
  @Max(0.9)
  scoringMinRatio?: number;

  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(20)
  leaderboardInterval?: number;
}

class UpdateQuizDto {
  @IsOptional()
  @IsString()
  @MinLength(2)
  @MaxLength(200)
  title?: string;

  @IsOptional()
  @IsString()
  @MaxLength(1000)
  description?: string;

  @IsOptional()
  @IsNumber()
  @Min(0.1)
  @Max(0.9)
  scoringMinRatio?: number;

  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(20)
  leaderboardInterval?: number;
}

class OptionDto {
  @IsString()
  @MinLength(1)
  @MaxLength(200)
  label!: string;

  @IsBoolean()
  isCorrect!: boolean;
}

class QuestionDto {
  @IsIn(['MULTIPLE_CHOICE', 'TRUE_FALSE'])
  questionType!: 'MULTIPLE_CHOICE' | 'TRUE_FALSE';

  @IsString()
  @MinLength(2)
  @MaxLength(500)
  prompt!: string;

  @IsOptional()
  @IsString()
  @MaxLength(500)
  imageUrl?: string | null;

  @IsInt()
  @Min(5)
  @Max(180)
  timeLimitSec!: number;

  @IsInt()
  @Min(100)
  @Max(5000)
  basePoints!: number;

  @IsArray()
  @ArrayMinSize(2)
  @ArrayMaxSize(4)
  @ValidateNested({ each: true })
  @Type(() => OptionDto)
  options!: OptionDto[];
}

class BulkQuestionsDto {
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(100)
  @ValidateNested({ each: true })
  @Type(() => QuestionDto)
  questions!: QuestionDto[];
}

function detectImageExtension(buffer: Buffer): string | null {
  if (buffer.length < 12) return null;
  // PNG
  if (buffer[0] === 0x89 && buffer[1] === 0x50 && buffer[2] === 0x4e && buffer[3] === 0x47) {
    return '.png';
  }
  // JPEG
  if (buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) {
    return '.jpg';
  }
  // WEBP
  if (
    buffer.subarray(0, 4).toString('ascii') === 'RIFF' &&
    buffer.subarray(8, 12).toString('ascii') === 'WEBP'
  ) {
    return '.webp';
  }
  return null;
}

@Controller('api/quizzes')
@UseGuards(JwtAuthGuard)
@Roles('SUPER_ADMIN', 'HOST')
export class QuizzesController {
  constructor(private readonly quizzesService: QuizzesService) {}

  @Get()
  list(@Req() req: AuthenticatedRequest) {
    return this.quizzesService.listQuizzes(req.user!);
  }

  @Get(':id')
  getOne(@Req() req: AuthenticatedRequest, @Param('id', ParseUUIDPipe) id: string) {
    return this.quizzesService.getQuizWithQuestions(id, req.user!);
  }

  @Post()
  create(@Req() req: AuthenticatedRequest, @Body() dto: CreateQuizDto) {
    return this.quizzesService.createQuiz(req.user!, dto);
  }

  @Put(':id')
  update(
    @Req() req: AuthenticatedRequest,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateQuizDto,
  ) {
    return this.quizzesService.updateQuiz(req.user!, id, dto);
  }

  @Delete(':id')
  remove(@Req() req: AuthenticatedRequest, @Param('id', ParseUUIDPipe) id: string) {
    return this.quizzesService.deleteQuiz(req.user!, id);
  }

  @Post(':id/questions')
  addQuestion(
    @Req() req: AuthenticatedRequest,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: QuestionDto,
  ) {
    return this.quizzesService.addQuestion(req.user!, id, dto);
  }

  @Post(':id/questions/bulk')
  addQuestionsBulk(
    @Req() req: AuthenticatedRequest,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: BulkQuestionsDto,
  ) {
    return this.quizzesService.addQuestionsBulk(req.user!, id, dto.questions);
  }

  @Put(':id/questions/:questionId')
  updateQuestion(
    @Req() req: AuthenticatedRequest,
    @Param('id', ParseUUIDPipe) id: string,
    @Param('questionId', ParseUUIDPipe) questionId: string,
    @Body() dto: QuestionDto,
  ) {
    return this.quizzesService.updateQuestion(req.user!, id, questionId, dto);
  }

  @Delete(':id/questions/:questionId')
  deleteQuestion(
    @Req() req: AuthenticatedRequest,
    @Param('id', ParseUUIDPipe) id: string,
    @Param('questionId', ParseUUIDPipe) questionId: string,
  ) {
    return this.quizzesService.deleteQuestion(req.user!, id, questionId);
  }

  @Post('upload-image')
  @UseInterceptors(
    FileInterceptor('file', {
      limits: { fileSize: 2 * 1024 * 1024 },
    }),
  )
  uploadImage(@UploadedFile() file?: Express.Multer.File) {
    if (!file || !file.buffer) {
      throw new BadRequestException('Image file is required.');
    }
    const ext = detectImageExtension(file.buffer);
    if (!ext) {
      throw new BadRequestException('Only PNG, JPEG, and WEBP image files are permitted.');
    }
    const uploadsDir = path.resolve(process.cwd(), 'uploads');
    fs.mkdirSync(uploadsDir, { recursive: true });
    const filename = `${crypto.randomUUID()}${ext}`;
    fs.writeFileSync(path.join(uploadsDir, filename), file.buffer);
    return { imageUrl: `/uploads/${filename}` };
  }
}
