import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import * as crypto from 'crypto';
import { QuestionType } from '@mitraa/shared';
import { DatabaseService } from '../database/database.service';
import { AdminUserPayload } from '../auth/auth.service';
import { AuditService } from '../audit/audit.service';
import { sanitizePlainText, validateSafeImageUrl } from '../common/sanitize';

export interface OptionInput {
  label: string;
  isCorrect: boolean;
}

export interface QuestionInput {
  questionType: QuestionType;
  prompt: string;
  imageUrl?: string | null;
  timeLimitSec: number;
  basePoints: number;
  options: OptionInput[];
}

export interface QuizRecord {
  id: string;
  createdBy: string;
  title: string;
  description: string;
  scoringMinRatio: number;
  leaderboardInterval: number;
  questionCount?: number;
  createdAt: string;
  updatedAt: string;
}

export interface QuestionRecord {
  id: string;
  quizId: string;
  questionType: QuestionType;
  prompt: string;
  imageUrl: string | null;
  timeLimitSec: number;
  basePoints: number;
  orderIndex: number;
  options: Array<{
    id: string;
    label: string;
    isCorrect: boolean;
    optionIndex: number;
  }>;
}

@Injectable()
export class QuizzesService {
  constructor(
    private readonly db: DatabaseService,
    private readonly audit: AuditService,
  ) {}

  async listQuizzes(user: AdminUserPayload): Promise<QuizRecord[]> {
    const query =
      user.role === 'SUPER_ADMIN'
        ? `SELECT q.id, q.created_by, q.title, q.description, q.scoring_min_ratio, q.leaderboard_interval,
                  q.created_at, q.updated_at, COUNT(qs.id)::int AS question_count
           FROM quizzes q
           LEFT JOIN questions qs ON qs.quiz_id = q.id
           GROUP BY q.id
           ORDER BY q.created_at DESC`
        : `SELECT q.id, q.created_by, q.title, q.description, q.scoring_min_ratio, q.leaderboard_interval,
                  q.created_at, q.updated_at, COUNT(qs.id)::int AS question_count
           FROM quizzes q
           LEFT JOIN questions qs ON qs.quiz_id = q.id
           WHERE q.created_by = $1
           GROUP BY q.id
           ORDER BY q.created_at DESC`;

    const res = await this.db.query<{
      id: string;
      created_by: string;
      title: string;
      description: string;
      scoring_min_ratio: string | number;
      leaderboard_interval: number;
      created_at: string;
      updated_at: string;
      question_count: number;
    }>(query, user.role === 'SUPER_ADMIN' ? [] : [user.sub]);

    return res.rows.map((r) => ({
      id: r.id,
      createdBy: r.created_by,
      title: r.title,
      description: r.description,
      scoringMinRatio: Number(r.scoring_min_ratio),
      leaderboardInterval: r.leaderboard_interval,
      questionCount: Number(r.question_count || 0),
      createdAt: r.created_at,
      updatedAt: r.updated_at,
    }));
  }

  async getQuizWithQuestions(
    quizId: string,
    user?: AdminUserPayload,
  ): Promise<QuizRecord & { questions: QuestionRecord[] }> {
    const quizRes = await this.db.query<{
      id: string;
      created_by: string;
      title: string;
      description: string;
      scoring_min_ratio: string | number;
      leaderboard_interval: number;
      created_at: string;
      updated_at: string;
    }>('SELECT * FROM quizzes WHERE id = $1', [quizId]);

    const q = quizRes.rows[0];
    if (!q) {
      throw new NotFoundException('Quiz not found.');
    }
    if (user && user.role !== 'SUPER_ADMIN' && q.created_by !== user.sub) {
      throw new ForbiddenException('You do not have access to this quiz.');
    }

    const questionsRes = await this.db.query<{
      id: string;
      quiz_id: string;
      question_type: QuestionType;
      prompt: string;
      image_url: string | null;
      time_limit_sec: number;
      base_points: number;
      order_index: number;
    }>('SELECT * FROM questions WHERE quiz_id = $1 ORDER BY order_index ASC', [quizId]);

    const questions: QuestionRecord[] = [];
    for (const row of questionsRes.rows) {
      const optRes = await this.db.query<{
        id: string;
        label: string;
        is_correct: boolean;
        option_index: number;
      }>('SELECT id, label, is_correct, option_index FROM answer_options WHERE question_id = $1 ORDER BY option_index ASC', [
        row.id,
      ]);
      questions.push({
        id: row.id,
        quizId: row.quiz_id,
        questionType: row.question_type,
        prompt: row.prompt,
        imageUrl: row.image_url,
        timeLimitSec: row.time_limit_sec,
        basePoints: row.base_points,
        orderIndex: row.order_index,
        options: optRes.rows.map((o) => ({
          id: o.id,
          label: o.label,
          isCorrect: o.is_correct,
          optionIndex: o.option_index,
        })),
      });
    }

    return {
      id: q.id,
      createdBy: q.created_by,
      title: q.title,
      description: q.description,
      scoringMinRatio: Number(q.scoring_min_ratio),
      leaderboardInterval: q.leaderboard_interval,
      createdAt: q.created_at,
      updatedAt: q.updated_at,
      questions,
    };
  }

  async createQuiz(
    user: AdminUserPayload,
    input: { title: string; description?: string; scoringMinRatio?: number; leaderboardInterval?: number },
  ): Promise<QuizRecord> {
    const id = crypto.randomUUID();
    const title = sanitizePlainText(input.title, 200);
    if (!title) throw new BadRequestException('Quiz title is required.');
    const description = sanitizePlainText(input.description || '', 1000);
    const scoringMinRatio = Math.min(Math.max(input.scoringMinRatio ?? 0.5, 0.1), 0.9);
    const leaderboardInterval = Math.min(Math.max(input.leaderboardInterval ?? 3, 1), 20);

    await this.db.query(
      `INSERT INTO quizzes (id, created_by, title, description, scoring_min_ratio, leaderboard_interval)
       VALUES ($1, $2, $3, $4, $5, $6)`,
      [id, user.sub, title, description, scoringMinRatio, leaderboardInterval],
    );

    await this.audit.log({
      actorAdminId: user.sub,
      action: 'QUIZ_CREATED',
      resourceType: 'quiz',
      resourceId: id,
    });

    const created = await this.getQuizWithQuestions(id, user);
    return {
      id: created.id,
      createdBy: created.createdBy,
      title: created.title,
      description: created.description,
      scoringMinRatio: created.scoringMinRatio,
      leaderboardInterval: created.leaderboardInterval,
      questionCount: 0,
      createdAt: created.createdAt,
      updatedAt: created.updatedAt,
    };
  }

  async updateQuiz(
    user: AdminUserPayload,
    quizId: string,
    input: { title?: string; description?: string; scoringMinRatio?: number; leaderboardInterval?: number },
  ): Promise<QuizRecord> {
    const existing = await this.getQuizWithQuestions(quizId, user);
    const title = input.title !== undefined ? sanitizePlainText(input.title, 200) : existing.title;
    if (!title) throw new BadRequestException('Quiz title cannot be empty.');
    const description =
      input.description !== undefined ? sanitizePlainText(input.description, 1000) : existing.description;
    const scoringMinRatio =
      input.scoringMinRatio !== undefined
        ? Math.min(Math.max(input.scoringMinRatio, 0.1), 0.9)
        : existing.scoringMinRatio;
    const leaderboardInterval =
      input.leaderboardInterval !== undefined
        ? Math.min(Math.max(input.leaderboardInterval, 1), 20)
        : existing.leaderboardInterval;

    await this.db.query(
      `UPDATE quizzes
       SET title = $1, description = $2, scoring_min_ratio = $3, leaderboard_interval = $4, updated_at = NOW()
       WHERE id = $5`,
      [title, description, scoringMinRatio, leaderboardInterval, quizId],
    );

    await this.audit.log({
      actorAdminId: user.sub,
      action: 'QUIZ_UPDATED',
      resourceType: 'quiz',
      resourceId: quizId,
    });

    const updated = await this.getQuizWithQuestions(quizId, user);
    return {
      id: updated.id,
      createdBy: updated.createdBy,
      title: updated.title,
      description: updated.description,
      scoringMinRatio: updated.scoringMinRatio,
      leaderboardInterval: updated.leaderboardInterval,
      questionCount: updated.questions.length,
      createdAt: updated.createdAt,
      updatedAt: updated.updatedAt,
    };
  }

  async deleteQuiz(user: AdminUserPayload, quizId: string): Promise<{ deleted: true }> {
    await this.getQuizWithQuestions(quizId, user);
    const activeEvents = await this.db.query<{ id: string }>(
      "SELECT id FROM event_sessions WHERE quiz_id = $1 AND status IN ('LOBBY', 'LIVE', 'PAUSED') LIMIT 1",
      [quizId],
    );
    if (activeEvents.rows.length > 0) {
      throw new BadRequestException('Cannot delete a quiz with an active event session.');
    }

    await this.db.query('DELETE FROM event_sessions WHERE quiz_id = $1', [quizId]);
    await this.db.query('DELETE FROM quizzes WHERE id = $1', [quizId]);

    await this.audit.log({
      actorAdminId: user.sub,
      action: 'QUIZ_DELETED',
      resourceType: 'quiz',
      resourceId: quizId,
    });
    return { deleted: true };
  }

  private validateQuestionInput(input: QuestionInput): {
    prompt: string;
    imageUrl: string | null;
    options: OptionInput[];
  } {
    const prompt = sanitizePlainText(input.prompt, 500);
    if (!prompt) throw new BadRequestException('Question prompt is required.');

    let imageUrl: string | null = null;
    try {
      imageUrl = validateSafeImageUrl(input.imageUrl);
    } catch (err) {
      throw new BadRequestException((err as Error).message);
    }

    const sanitizedOptions = (input.options || []).map((o) => ({
      label: sanitizePlainText(o.label, 200),
      isCorrect: Boolean(o.isCorrect),
    }));

    if (input.questionType === 'TRUE_FALSE') {
      if (sanitizedOptions.length !== 2) {
        throw new BadRequestException('True/False questions must have exactly 2 options.');
      }
    } else if (sanitizedOptions.length < 2 || sanitizedOptions.length > 4) {
      throw new BadRequestException('Multiple-choice questions must have between 2 and 4 options.');
    }

    if (sanitizedOptions.some((o) => !o.label)) {
      throw new BadRequestException('All answer options must have non-empty text.');
    }
    const correctCount = sanitizedOptions.filter((o) => o.isCorrect).length;
    if (correctCount !== 1) {
      throw new BadRequestException('Exactly one answer option must be marked as correct.');
    }

    return { prompt, imageUrl, options: sanitizedOptions };
  }

  async addQuestion(user: AdminUserPayload, quizId: string, input: QuestionInput): Promise<QuestionRecord> {
    const quiz = await this.getQuizWithQuestions(quizId, user);
    const { prompt, imageUrl, options } = this.validateQuestionInput(input);

    const questionId = crypto.randomUUID();
    const orderIndex = quiz.questions.length;
    const timeLimitSec = Math.min(Math.max(Math.round(input.timeLimitSec), 5), 180);
    const basePoints = Math.min(Math.max(Math.round(input.basePoints), 100), 5000);

    await this.db.withTransaction(async (client) => {
      await client.query(
        `INSERT INTO questions (id, quiz_id, question_type, prompt, image_url, time_limit_sec, base_points, order_index)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
        [questionId, quizId, input.questionType, prompt, imageUrl, timeLimitSec, basePoints, orderIndex],
      );

      for (let i = 0; i < options.length; i++) {
        await client.query(
          `INSERT INTO answer_options (id, question_id, label, is_correct, option_index)
           VALUES ($1, $2, $3, $4, $5)`,
          [crypto.randomUUID(), questionId, options[i].label, options[i].isCorrect, i],
        );
      }
    });

    await this.audit.log({
      actorAdminId: user.sub,
      action: 'QUESTION_ADDED',
      resourceType: 'question',
      resourceId: questionId,
      metadata: { quizId },
    });

    const refreshed = await this.getQuizWithQuestions(quizId, user);
    return refreshed.questions.find((q) => q.id === questionId)!;
  }

  async addQuestionsBulk(
    user: AdminUserPayload,
    quizId: string,
    inputs: QuestionInput[],
  ): Promise<QuestionRecord[]> {
    const quiz = await this.getQuizWithQuestions(quizId, user);
    if (!inputs.length || inputs.length > 100) {
      throw new BadRequestException('Bulk import accepts between 1 and 100 questions per batch.');
    }

    const validated = inputs.map((item) => ({
      ...item,
      ...this.validateQuestionInput(item),
      timeLimitSec: Math.min(Math.max(Math.round(item.timeLimitSec), 5), 180),
      basePoints: Math.min(Math.max(Math.round(item.basePoints), 100), 5000),
    }));

    let nextOrder = quiz.questions.length;
    await this.db.withTransaction(async (client) => {
      for (const q of validated) {
        const questionId = crypto.randomUUID();
        await client.query(
          `INSERT INTO questions (id, quiz_id, question_type, prompt, image_url, time_limit_sec, base_points, order_index)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
          [questionId, quizId, q.questionType, q.prompt, q.imageUrl, q.timeLimitSec, q.basePoints, nextOrder++],
        );

        for (let i = 0; i < q.options.length; i++) {
          await client.query(
            `INSERT INTO answer_options (id, question_id, label, is_correct, option_index)
             VALUES ($1, $2, $3, $4, $5)`,
            [crypto.randomUUID(), questionId, q.options[i].label, q.options[i].isCorrect, i],
          );
        }
      }
    });

    await this.audit.log({
      actorAdminId: user.sub,
      action: 'QUESTIONS_BULK_ADDED',
      resourceType: 'quiz',
      resourceId: quizId,
      metadata: { count: validated.length },
    });

    const refreshed = await this.getQuizWithQuestions(quizId, user);
    return refreshed.questions;
  }

  async updateQuestion(
    user: AdminUserPayload,
    quizId: string,
    questionId: string,
    input: QuestionInput,
  ): Promise<QuestionRecord> {
    const quiz = await this.getQuizWithQuestions(quizId, user);
    const target = quiz.questions.find((q) => q.id === questionId);
    if (!target) throw new NotFoundException('Question not found in this quiz.');

    const { prompt, imageUrl, options } = this.validateQuestionInput(input);
    const timeLimitSec = Math.min(Math.max(Math.round(input.timeLimitSec), 5), 180);
    const basePoints = Math.min(Math.max(Math.round(input.basePoints), 100), 5000);

    await this.db.withTransaction(async (client) => {
      await client.query(
        `UPDATE questions
         SET question_type = $1, prompt = $2, image_url = $3, time_limit_sec = $4, base_points = $5
         WHERE id = $6 AND quiz_id = $7`,
        [input.questionType, prompt, imageUrl, timeLimitSec, basePoints, questionId, quizId],
      );

      await client.query('DELETE FROM answer_options WHERE question_id = $1', [questionId]);
      for (let i = 0; i < options.length; i++) {
        await client.query(
          `INSERT INTO answer_options (id, question_id, label, is_correct, option_index)
           VALUES ($1, $2, $3, $4, $5)`,
          [crypto.randomUUID(), questionId, options[i].label, options[i].isCorrect, i],
        );
      }
    });

    const refreshed = await this.getQuizWithQuestions(quizId, user);
    return refreshed.questions.find((q) => q.id === questionId)!;
  }

  async deleteQuestion(
    user: AdminUserPayload,
    quizId: string,
    questionId: string,
  ): Promise<{ deleted: true }> {
    const quiz = await this.getQuizWithQuestions(quizId, user);
    const target = quiz.questions.find((q) => q.id === questionId);
    if (!target) throw new NotFoundException('Question not found.');

    await this.db.query('DELETE FROM questions WHERE id = $1 AND quiz_id = $2', [questionId, quizId]);

    const remaining = quiz.questions.filter((q) => q.id !== questionId);
    for (let i = 0; i < remaining.length; i++) {
      await this.db.query('UPDATE questions SET order_index = $1 WHERE id = $2', [i, remaining[i].id]);
    }

    return { deleted: true };
  }
}
