export type QuestionType = 'MULTIPLE_CHOICE' | 'TRUE_FALSE';

export type EventStatus = 'LOBBY' | 'LIVE' | 'PAUSED' | 'ENDED';

export type QuestionPhase = 'IDLE' | 'QUESTION_OPEN' | 'QUESTION_CLOSED' | 'LEADERBOARD' | 'PODIUM';

export interface PublicOptionDto {
  id: string;
  label: string;
  optionIndex: number;
}

export interface PublicQuestionDto {
  id: string;
  questionType: QuestionType;
  prompt: string;
  imageUrl: string | null;
  timeLimitSec: number;
  basePoints: number;
  orderIndex: number;
  totalQuestions: number;
  options: PublicOptionDto[];
}

export interface QuestionOpenPayload {
  sessionId: string;
  question: PublicQuestionDto;
  openedAt: number;
  deadlineAt: number;
  serverNow: number;
}

export interface OptionDistributionItem {
  optionId: string;
  label: string;
  count: number;
  isCorrect: boolean;
}

export interface QuestionClosedPayload {
  sessionId: string;
  questionId: string;
  correctOptionId: string;
  totalAnswers: number;
  distribution: OptionDistributionItem[];
  suggestLeaderboard: boolean;
  questionNumber: number;
  totalQuestions: number;
}

export interface AnswerAckPayload {
  questionId: string;
  accepted: boolean;
  reason?: string;
}

export interface ParticipantQuestionResultPayload {
  questionId: string;
  answered: boolean;
  isCorrect: boolean;
  pointsEarned: number;
  totalScore: number;
  rank: number;
  totalParticipants: number;
  correctOptionId: string;
}

export const SOCKET_EVENTS = {
  // Server -> Clients
  EVENT_STATE: 'event:state',
  PARTICIPANT_JOINED: 'participant:joined',
  PARTICIPANT_COUNT: 'participant:count',
  QUESTION_OPEN: 'question:open',
  QUESTION_CLOSED: 'question:closed',
  EVENT_PAUSED: 'event:paused',
  EVENT_RESUMED: 'event:resumed',
  ANSWER_ACK: 'answer:ack',
  ANSWER_STATS: 'answer:stats',
  PARTICIPANT_RESULT: 'participant:result',
  LEADERBOARD_TOP5: 'leaderboard:top5',
  EVENT_ENDED: 'event:ended',
  ERROR: 'quiz:error',

  // Client -> Server
  ANSWER_SUBMIT: 'answer:submit',
  HOST_START_EVENT: 'host:start_event',
  HOST_NEXT_QUESTION: 'host:next_question',
  HOST_CLOSE_QUESTION: 'host:close_question',
  HOST_PAUSE_EVENT: 'host:pause_event',
  HOST_RESUME_EVENT: 'host:resume_event',
  HOST_REVEAL_LEADERBOARD: 'host:reveal_leaderboard',
  HOST_END_EVENT: 'host:end_event',
} as const;
