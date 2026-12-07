import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { motion } from 'framer-motion';
import { CheckCircle2, Clock, PauseCircle, Trophy, Wifi, WifiOff, XCircle } from 'lucide-react';
import {
  AnswerAckPayload,
  EventStatus,
  ParticipantQuestionResultPayload,
  PublicQuestionDto,
  QuestionOpenPayload,
  QuestionPhase,
  SOCKET_EVENTS,
} from '@mitraa/shared';
import { BrandLogo } from '../components/BrandLogo';
import { Mascot, MascotMood } from '../components/Mascot';
import { createQuizSocket } from '../lib/socket';

interface StoredParticipant {
  sessionId: string;
  eventTitle: string;
  participantId: string;
  displayName: string;
  participantToken: string;
}

const OPTION_THEMES = [
  'bg-[#514AD7] hover:bg-[#433CC0] border-[#737AFF]',
  'bg-[#6C63FF] hover:bg-[#5A52E6] border-[#9095FF]',
  'bg-indigo-700 hover:bg-indigo-800 border-indigo-400',
  'bg-violet-700 hover:bg-violet-800 border-violet-400',
];

export const PlayPage: React.FC = () => {
  const { sessionId } = useParams<{ sessionId: string }>();
  const navigate = useNavigate();

  const stored = useMemo<StoredParticipant | null>(() => {
    try {
      const raw = sessionStorage.getItem('mitraa_participant');
      if (!raw) return null;
      const parsed = JSON.parse(raw) as StoredParticipant;
      return parsed.sessionId === sessionId ? parsed : null;
    } catch {
      return null;
    }
  }, [sessionId]);

  const [connected, setConnected] = useState(false);
  const [eventTitle, setEventTitle] = useState(stored?.eventTitle || 'MY MiTRAA Live Quiz');
  const [status, setStatus] = useState<EventStatus>('LOBBY');
  const [phase, setPhase] = useState<QuestionPhase>('IDLE');
  const [question, setQuestion] = useState<PublicQuestionDto | null>(null);
  const [deadlineAt, setDeadlineAt] = useState<number | null>(null);
  const [clockOffsetMs, setClockOffsetMs] = useState(0);
  const [secondsLeft, setSecondsLeft] = useState<number>(0);

  const [selectedOptionId, setSelectedOptionId] = useState<string | null>(null);
  const [submitted, setSubmitted] = useState(false);
  const [submitNote, setSubmitNote] = useState<string | null>(null);
  const [result, setResult] = useState<ParticipantQuestionResultPayload | null>(null);
  const [score, setScore] = useState(0);
  const [rank, setRank] = useState(0);
  const [totalParticipants, setTotalParticipants] = useState(0);

  const socketRef = useRef<ReturnType<typeof createQuizSocket> | null>(null);

  useEffect(() => {
    if (!stored) {
      navigate('/join', { replace: true });
      return;
    }

    const socket = createQuizSocket({
      role: 'participant',
      participantToken: stored.participantToken,
    });
    socketRef.current = socket;

    socket.on('connect', () => setConnected(true));
    socket.on('disconnect', () => setConnected(false));

    socket.on(SOCKET_EVENTS.EVENT_STATE, (state: any) => {
      setEventTitle(state.title || stored.eventTitle);
      setStatus(state.status);
      setPhase(state.phase);
      setScore(state.myTotalScore ?? 0);
      setRank(state.myRank ?? 0);
      setTotalParticipants(state.participantCount ?? 0);
      if (state.serverNow) {
        setClockOffsetMs(state.serverNow - Date.now());
      }
      if (state.question) {
        setQuestion(state.question);
        setDeadlineAt(state.deadlineAt);
        setSubmitted(Boolean(state.alreadyAnswered));
      } else {
        setQuestion(null);
        setDeadlineAt(null);
      }
    });

    socket.on(SOCKET_EVENTS.PARTICIPANT_COUNT, (payload: { count: number }) => {
      setTotalParticipants(payload.count);
    });

    socket.on(SOCKET_EVENTS.QUESTION_OPEN, (payload: QuestionOpenPayload) => {
      setStatus('LIVE');
      setPhase('QUESTION_OPEN');
      setQuestion(payload.question);
      setDeadlineAt(payload.deadlineAt);
      setClockOffsetMs(payload.serverNow - Date.now());
      setSelectedOptionId(null);
      setSubmitted(false);
      setSubmitNote(null);
      setResult(null);
    });

    socket.on(SOCKET_EVENTS.EVENT_PAUSED, () => {
      setStatus('PAUSED');
    });

    socket.on(SOCKET_EVENTS.EVENT_RESUMED, (payload: { deadlineAt: number | null; serverNow: number }) => {
      setStatus('LIVE');
      setClockOffsetMs(payload.serverNow - Date.now());
      setDeadlineAt(payload.deadlineAt);
    });

    socket.on(SOCKET_EVENTS.ANSWER_ACK, (ack: AnswerAckPayload) => {
      if (ack.accepted) {
        setSubmitted(true);
        setSubmitNote('Answer locked in!');
      } else {
        setSubmitted(true);
        setSubmitNote(
          ack.reason === 'LATE_SUBMISSION'
            ? 'Time expired before submission.'
            : ack.reason === 'DUPLICATE_ANSWER'
              ? 'Your answer was already recorded.'
              : 'Submission not accepted.',
        );
      }
    });

    socket.on(SOCKET_EVENTS.PARTICIPANT_RESULT, (res: ParticipantQuestionResultPayload) => {
      setScore(res.totalScore);
      setRank(res.rank);
      setTotalParticipants(res.totalParticipants);
      if (res.questionId !== 'FINAL') {
        setPhase('QUESTION_CLOSED');
        setResult(res);
      }
    });

    socket.on(SOCKET_EVENTS.LEADERBOARD_TOP5, () => {
      setPhase('LEADERBOARD');
    });

    socket.on(SOCKET_EVENTS.EVENT_ENDED, (payload: { totalParticipants: number }) => {
      setStatus('ENDED');
      setPhase('PODIUM');
      setTotalParticipants(payload.totalParticipants);
    });

    return () => {
      socket.disconnect();
    };
  }, [navigate, stored]);

  useEffect(() => {
    if (status !== 'LIVE' || phase !== 'QUESTION_OPEN' || !deadlineAt) {
      return;
    }
    const tick = () => {
      const approxServerNow = Date.now() + clockOffsetMs;
      const rem = Math.max(0, Math.ceil((deadlineAt - approxServerNow) / 1000));
      setSecondsLeft(rem);
    };
    tick();
    const id = setInterval(tick, 200);
    return () => clearInterval(id);
  }, [status, phase, deadlineAt, clockOffsetMs]);

  const submitAnswer = (optionId: string) => {
    if (!question || submitted || status !== 'LIVE' || phase !== 'QUESTION_OPEN') return;
    setSelectedOptionId(optionId);
    setSubmitted(true);
    socketRef.current?.emit(SOCKET_EVENTS.ANSWER_SUBMIT, {
      questionId: question.id,
      optionId,
    });
  };

  if (!stored) return null;

  const mascotMood: MascotMood =
    status === 'ENDED'
      ? 'happy'
      : phase === 'QUESTION_CLOSED'
        ? result?.isCorrect
          ? 'happy'
          : 'idle'
        : phase === 'QUESTION_OPEN'
          ? 'curious'
          : 'idle';

  return (
    <div className="min-h-screen mitraa-cosmos-bg flex flex-col justify-between px-4 py-4 text-white">
      {/* Top Bar */}
      <header className="mx-auto flex w-full max-w-lg items-center justify-between gap-2">
        <BrandLogo variant="dark" size="sm" subtitle="" />
        <div className="flex items-center gap-2">
          <div className="rounded-xl border border-white/15 bg-white/10 px-3 py-1.5 text-right">
            <p className="text-[10px] uppercase tracking-wider text-[#C8BEFF]">{stored.displayName}</p>
            <p className="font-mono text-sm font-bold text-white">{score.toLocaleString()} pts</p>
          </div>
          <span
            title={connected ? 'Connected' : 'Reconnecting'}
            className={`flex h-9 w-9 items-center justify-center rounded-xl border ${
              connected ? 'border-emerald-400/40 bg-emerald-500/20 text-emerald-300' : 'border-amber-400/40 bg-amber-500/20 text-amber-300'
            }`}
          >
            {connected ? <Wifi className="h-4 w-4" /> : <WifiOff className="h-4 w-4" />}
          </span>
        </div>
      </header>

      {/* Main Mobile Stage */}
      <main className="mx-auto my-5 flex w-full max-w-lg flex-1 flex-col justify-center">
        {status === 'LOBBY' && (
          <motion.div
            initial={{ opacity: 0, scale: 0.95 }}
            animate={{ opacity: 1, scale: 1 }}
            className="rounded-3xl border border-white/15 bg-white/10 p-8 text-center backdrop-blur-md"
          >
            <Mascot mood="idle" size="lg" caption="You're in!" />
            <h1 className="mt-5 font-display text-2xl font-extrabold text-white">{eventTitle}</h1>
            <p className="mt-2 text-base text-[#D8DBFF]">
              Welcome, <span className="font-bold text-white">{stored.displayName}</span>! Look at the main screen — the host will start shortly.
            </p>
            <div className="mt-6 inline-flex items-center gap-2 rounded-full bg-[#6C63FF]/30 px-4 py-2 text-sm font-semibold text-[#EDEBFF]">
              <span>{totalParticipants} participant{totalParticipants === 1 ? '' : 's'} connected</span>
            </div>
          </motion.div>
        )}

        {status === 'PAUSED' && (
          <div className="rounded-3xl border border-amber-300/40 bg-amber-500/15 p-8 text-center backdrop-blur-md">
            <PauseCircle className="mx-auto h-14 w-14 text-amber-300" />
            <h2 className="mt-4 font-display text-2xl font-bold">Quiz Paused</h2>
            <p className="mt-2 text-sm text-[#D8DBFF]">Waiting for the host to resume...</p>
          </div>
        )}

        {status === 'LIVE' && phase === 'QUESTION_OPEN' && question && (
          <motion.div
            key={question.id}
            initial={{ opacity: 0, y: 12 }}
            animate={{ opacity: 1, y: 0 }}
            className="space-y-4"
          >
            <div className="flex items-center justify-between rounded-2xl border border-white/15 bg-white/10 px-4 py-3 backdrop-blur-md">
              <span className="text-xs font-bold uppercase tracking-wider text-[#C8BEFF]">
                Question {question.orderIndex + 1} / {question.totalQuestions}
              </span>
              <div className="flex items-center gap-1.5 font-mono text-xl font-bold text-white">
                <Clock className={`h-5 w-5 ${secondsLeft <= 5 ? 'text-rose-400 animate-pulse' : 'text-[#9095FF]'}`} />
                <span className={secondsLeft <= 5 ? 'text-rose-300' : ''}>{secondsLeft}s</span>
              </div>
            </div>

            <div className="rounded-3xl border border-white/15 bg-white p-5 text-[#1A1A2E] shadow-xl">
              {question.imageUrl && (
                <img
                  src={question.imageUrl}
                  alt="Question illustration"
                  className="mb-4 max-h-44 w-full rounded-2xl object-contain bg-[#F6F7FB]"
                />
              )}
              <h2 className="font-display text-lg font-bold leading-snug sm:text-xl">
                {question.prompt}
              </h2>
            </div>

            {submitted ? (
              <div className="rounded-3xl border border-[#737AFF]/40 bg-[#514AD7]/30 p-7 text-center backdrop-blur-md">
                <Mascot mood="launch" size="sm" />
                <p className="mt-3 font-display text-xl font-bold text-white">
                  {submitNote || 'Answer Submitted!'}
                </p>
                <p className="mt-1 text-sm text-[#D8DBFF]">
                  Waiting for timer & results reveal...
                </p>
              </div>
            ) : (
              <div className="grid grid-cols-1 gap-3">
                {question.options.map((opt, idx) => (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => submitAnswer(opt.id)}
                    className={`flex items-center gap-3 rounded-2xl border-2 px-5 py-4 text-left text-base font-bold text-white shadow-lg transition active:scale-[0.98] ${
                      OPTION_THEMES[idx % OPTION_THEMES.length]
                    } ${selectedOptionId === opt.id ? 'ring-4 ring-white' : ''}`}
                  >
                    <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-white/20 font-mono text-sm">
                      {String.fromCharCode(65 + idx)}
                    </span>
                    <span className="leading-snug">{opt.label}</span>
                  </button>
                ))}
              </div>
            )}
          </motion.div>
        )}

        {status === 'LIVE' && phase === 'QUESTION_CLOSED' && result && (
          <motion.div
            initial={{ opacity: 0, scale: 0.94 }}
            animate={{ opacity: 1, scale: 1 }}
            className={`rounded-3xl border p-8 text-center backdrop-blur-md ${
              result.isCorrect
                ? 'border-emerald-400/50 bg-emerald-500/20'
                : 'border-rose-400/40 bg-rose-500/15'
            }`}
          >
            <Mascot mood={mascotMood} size="md" />
            <div className="mt-4 flex items-center justify-center gap-2">
              {result.isCorrect ? (
                <CheckCircle2 className="h-8 w-8 text-emerald-300" />
              ) : (
                <XCircle className="h-8 w-8 text-rose-300" />
              )}
              <h2 className="font-display text-3xl font-extrabold">
                {result.isCorrect ? 'Correct!' : result.answered ? 'Not Quite' : "Time's Up!"}
              </h2>
            </div>
            <p className="mt-2 font-mono text-2xl font-bold text-white">
              +{result.pointsEarned} pts
            </p>
            <div className="mt-5 rounded-2xl bg-white/10 p-4 text-sm text-[#EDEBFF]">
              Total Score: <strong className="font-mono text-white">{result.totalScore}</strong> &middot; Rank{' '}
              <strong className="font-mono text-white">#{result.rank}</strong> of {result.totalParticipants}
            </div>
          </motion.div>
        )}

        {status === 'LIVE' && phase === 'LEADERBOARD' && (
          <div className="rounded-3xl border border-white/15 bg-white/10 p-8 text-center backdrop-blur-md">
            <Mascot mood="happy" size="md" />
            <Trophy className="mx-auto mt-4 h-10 w-10 text-amber-400" />
            <h2 className="mt-2 font-display text-2xl font-bold">Top 5 on the Big Screen!</h2>
            <p className="mt-2 text-sm text-[#D8DBFF]">
              Your current score: <strong className="font-mono text-white">{score.toLocaleString()}</strong> pts
              {rank > 0 ? ` (Rank #${rank})` : ''}
            </p>
          </div>
        )}

        {status === 'ENDED' && (
          <motion.div
            initial={{ opacity: 0, y: 16 }}
            animate={{ opacity: 1, y: 0 }}
            className="rounded-3xl border border-amber-300/40 bg-gradient-to-b from-[#514AD7]/50 to-[#0E0036]/80 p-8 text-center backdrop-blur-md"
          >
            <Mascot mood="happy" size="lg" />
            <h1 className="mt-4 font-display text-3xl font-extrabold text-white">Quiz Complete!</h1>
            <p className="mt-1 text-base text-[#D8DBFF]">Thank you for playing, {stored.displayName}</p>
            <div className="mt-6 grid grid-cols-2 gap-3">
              <div className="rounded-2xl bg-white/10 p-4">
                <p className="text-xs uppercase tracking-wider text-[#C8BEFF]">Final Score</p>
                <p className="mt-1 font-mono text-2xl font-bold text-white">{score.toLocaleString()}</p>
              </div>
              <div className="rounded-2xl bg-white/10 p-4">
                <p className="text-xs uppercase tracking-wider text-[#C8BEFF]">Final Rank</p>
                <p className="mt-1 font-mono text-2xl font-bold text-amber-300">
                  #{rank || '-'} <span className="text-sm text-[#C8BEFF]">/ {totalParticipants}</span>
                </p>
              </div>
            </div>
          </motion.div>
        )}
      </main>

      <footer className="text-center text-[11px] text-[#C8BEFF]/70">
        MY MiTRAA Live Quiz &middot; Secure Real-Time Arena
      </footer>
    </div>
  );
};
