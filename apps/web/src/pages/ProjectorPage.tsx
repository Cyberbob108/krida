import React, { useEffect, useState } from 'react';
import { useParams, useSearchParams } from 'react-router-dom';
import { motion } from 'framer-motion';
import { QRCodeSVG } from 'qrcode.react';
import { CheckCircle2, Clock, PauseCircle, Users } from 'lucide-react';
import {
  EventStatus,
  LeaderboardEntry,
  PublicQuestionDto,
  QuestionClosedPayload,
  QuestionOpenPayload,
  QuestionPhase,
  SOCKET_EVENTS,
} from '@mitraa/shared';
import { BrandLogo } from '../components/BrandLogo';
import { Mascot } from '../components/Mascot';
import { FloatingNames, LobbyParticipant } from '../components/FloatingNames';
import { TopFiveBoard } from '../components/TopFiveBoard';
import { Podium } from '../components/Podium';
import { api } from '../lib/api';
import { createQuizSocket } from '../lib/socket';

interface ProjectorSnapshot {
  sessionId: string;
  title: string;
  joinPin: string;
  joinUrl: string;
  status: EventStatus;
  phase: QuestionPhase;
  participantCount: number;
  participants: LobbyParticipant[];
  top5: LeaderboardEntry[];
}

export const ProjectorPage: React.FC = () => {
  const { sessionId } = useParams<{ sessionId: string }>();
  const [searchParams] = useSearchParams();
  const token = searchParams.get('token') || '';

  const [snapshot, setSnapshot] = useState<ProjectorSnapshot | null>(null);
  const [error, setError] = useState('');
  const [status, setStatus] = useState<EventStatus>('LOBBY');
  const [phase, setPhase] = useState<QuestionPhase>('IDLE');
  const [participants, setParticipants] = useState<LobbyParticipant[]>([]);
  const [participantCount, setParticipantCount] = useState(0);

  const [question, setQuestion] = useState<PublicQuestionDto | null>(null);
  const [deadlineAt, setDeadlineAt] = useState<number | null>(null);
  const [clockOffsetMs, setClockOffsetMs] = useState(0);
  const [secondsLeft, setSecondsLeft] = useState(0);
  const [liveAnswerCount, setLiveAnswerCount] = useState(0);
  const [closedData, setClosedData] = useState<QuestionClosedPayload | null>(null);
  const [top5, setTop5] = useState<LeaderboardEntry[]>([]);
  const [podium, setPodium] = useState<LeaderboardEntry[]>([]);

  useEffect(() => {
    if (!sessionId || !token) {
      setError('Missing projector access token.');
      return;
    }

    let socket: ReturnType<typeof createQuizSocket> | null = null;
    api
      .get<ProjectorSnapshot>(`/api/public/projector/${sessionId}?token=${encodeURIComponent(token)}`)
      .then((snap) => {
        setSnapshot(snap);
        setStatus(snap.status);
        setPhase(snap.phase);
        setParticipants(snap.participants);
        setParticipantCount(snap.participantCount);
        setTop5(snap.top5);
        setPodium(snap.top5.slice(0, 3));

        socket = createQuizSocket({
          role: 'projector',
          sessionId,
          projectorToken: token,
        });

        socket.on(SOCKET_EVENTS.PARTICIPANT_JOINED, (p: LobbyParticipant) => {
          setParticipants((prev) =>
            prev.some((x) => x.participantId === p.participantId) ? prev : [...prev, p],
          );
        });

        socket.on(SOCKET_EVENTS.PARTICIPANT_COUNT, (payload: { count: number }) => {
          setParticipantCount(payload.count);
        });

        socket.on(SOCKET_EVENTS.EVENT_STATE, (state: any) => {
          setStatus(state.status);
          setPhase(state.phase);
          setParticipantCount(state.participantCount ?? 0);
          if (state.serverNow) setClockOffsetMs(state.serverNow - Date.now());
          if (state.question) {
            setQuestion(state.question);
            setDeadlineAt(state.deadlineAt);
          }
          if (state.top5?.length) {
            setTop5(state.top5);
            setPodium(state.top5.slice(0, 3));
          }
        });

        socket.on(SOCKET_EVENTS.QUESTION_OPEN, (payload: QuestionOpenPayload) => {
          setStatus('LIVE');
          setPhase('QUESTION_OPEN');
          setQuestion(payload.question);
          setDeadlineAt(payload.deadlineAt);
          setClockOffsetMs(payload.serverNow - Date.now());
          setLiveAnswerCount(0);
          setClosedData(null);
        });

        socket.on(SOCKET_EVENTS.EVENT_PAUSED, () => setStatus('PAUSED'));
        socket.on(SOCKET_EVENTS.EVENT_RESUMED, (p: { deadlineAt: number | null; serverNow: number }) => {
          setStatus('LIVE');
          setClockOffsetMs(p.serverNow - Date.now());
          setDeadlineAt(p.deadlineAt);
        });

        socket.on(SOCKET_EVENTS.ANSWER_STATS, (payload: { totalAnswers: number }) => {
          setLiveAnswerCount(payload.totalAnswers);
        });

        socket.on(SOCKET_EVENTS.QUESTION_CLOSED, (payload: QuestionClosedPayload) => {
          setPhase('QUESTION_CLOSED');
          setClosedData(payload);
        });

        socket.on(SOCKET_EVENTS.LEADERBOARD_TOP5, (payload: { top5: LeaderboardEntry[] }) => {
          setPhase('LEADERBOARD');
          setTop5(payload.top5);
        });

        socket.on(SOCKET_EVENTS.EVENT_ENDED, (payload: { top5: LeaderboardEntry[]; podium: LeaderboardEntry[] }) => {
          setStatus('ENDED');
          setPhase('PODIUM');
          setTop5(payload.top5);
          setPodium(payload.podium);
        });
      })
      .catch((err) => setError(err.message || 'Unable to authorize projector view.'));

    return () => {
      socket?.disconnect();
    };
  }, [sessionId, token]);

  useEffect(() => {
    if (status !== 'LIVE' || phase !== 'QUESTION_OPEN' || !deadlineAt) return;
    const tick = () => {
      const approxServerNow = Date.now() + clockOffsetMs;
      setSecondsLeft(Math.max(0, Math.ceil((deadlineAt - approxServerNow) / 1000)));
    };
    tick();
    const id = setInterval(tick, 200);
    return () => clearInterval(id);
  }, [status, phase, deadlineAt, clockOffsetMs]);

  if (error) {
    return (
      <div className="min-h-screen mitraa-cosmos-bg flex items-center justify-center p-8 text-white">
        <div className="rounded-3xl border border-rose-400/40 bg-rose-500/15 p-8 text-center max-w-md">
          <h1 className="font-display text-2xl font-bold">Projector Access Denied</h1>
          <p className="mt-2 text-sm text-[#D8DBFF]">{error}</p>
        </div>
      </div>
    );
  }

  if (!snapshot) {
    return (
      <div className="min-h-screen mitraa-cosmos-bg flex items-center justify-center text-white">
        <Mascot mood="idle" size="lg" caption="Connecting projector display..." />
      </div>
    );
  }

  const maxCount = closedData
    ? Math.max(1, ...closedData.distribution.map((d) => d.count))
    : 1;

  return (
    <div className="min-h-screen mitraa-cosmos-bg flex flex-col justify-between px-6 py-6 text-white lg:px-12 lg:py-8">
      {/* Header */}
      <header className="flex flex-wrap items-center justify-between gap-4">
        <BrandLogo variant="dark" size="md" subtitle="EVENT STAGE" />
        <div className="flex items-center gap-4">
          <div className="rounded-2xl border border-white/15 bg-white/10 px-5 py-2.5 backdrop-blur-md">
            <span className="text-xs uppercase tracking-wider text-[#C8BEFF] mr-2">Join PIN</span>
            <span className="font-mono text-2xl font-bold tracking-[0.2em] text-white">
              {snapshot.joinPin}
            </span>
          </div>
          <div className="flex items-center gap-2 rounded-2xl border border-[#737AFF]/40 bg-[#514AD7]/40 px-5 py-2.5">
            <Users className="h-5 w-5 text-[#C8BEFF]" />
            <span className="font-mono text-2xl font-bold">{participantCount}</span>
          </div>
        </div>
      </header>

      {/* Main Stage */}
      <main className="my-6 flex flex-1 flex-col justify-center">
        {status === 'LOBBY' && (
          <div className="mx-auto grid w-full max-w-6xl grid-cols-1 items-center gap-8 lg:grid-cols-12">
            <div className="lg:col-span-5 flex flex-col items-center rounded-3xl border border-white/15 bg-white/10 p-8 text-center backdrop-blur-md">
              <div className="rounded-3xl bg-white p-5 shadow-2xl">
                <QRCodeSVG value={snapshot.joinUrl} size={230} fgColor="#1A1A2E" bgColor="#FFFFFF" />
              </div>
              <p className="mt-5 text-sm font-semibold uppercase tracking-widest text-[#C8BEFF]">
                Scan QR or visit join page
              </p>
              <p className="mt-1 font-mono text-5xl font-bold tracking-[0.22em] text-white">
                {snapshot.joinPin}
              </p>
            </div>

            <div className="lg:col-span-7 flex flex-col items-center text-center">
              <Mascot mood="wink" size="lg" />
              <h1 className="mt-4 font-display text-4xl font-extrabold tracking-tight md:text-5xl">
                {snapshot.title}
              </h1>
              <div className="mt-6 w-full rounded-3xl border border-white/10 bg-white/5 p-6 backdrop-blur-sm min-h-[220px]">
                <FloatingNames participants={participants} />
              </div>
            </div>
          </div>
        )}

        {status === 'PAUSED' && (
          <div className="mx-auto max-w-2xl rounded-3xl border border-amber-300/40 bg-amber-500/15 p-12 text-center backdrop-blur-md">
            <PauseCircle className="mx-auto h-20 w-20 text-amber-300" />
            <h2 className="mt-4 font-display text-4xl font-extrabold">Quiz Paused</h2>
            <p className="mt-2 text-lg text-[#D8DBFF]">The host will resume shortly.</p>
          </div>
        )}

        {status === 'LIVE' && phase === 'QUESTION_OPEN' && question && (
          <motion.div
            key={question.id}
            initial={{ opacity: 0, y: 18 }}
            animate={{ opacity: 1, y: 0 }}
            className="mx-auto w-full max-w-6xl space-y-6"
          >
            <div className="flex items-center justify-between">
              <span className="rounded-full bg-[#6C63FF]/30 border border-[#9095FF]/40 px-5 py-2 text-lg font-bold text-[#EDEBFF]">
                Question {question.orderIndex + 1} of {question.totalQuestions}
              </span>
              <div className="flex items-center gap-6">
                <div className="rounded-2xl border border-white/15 bg-white/10 px-5 py-2.5 text-center">
                  <p className="text-xs uppercase tracking-wider text-[#C8BEFF]">Answers In</p>
                  <p className="font-mono text-3xl font-bold text-white">{liveAnswerCount}</p>
                </div>
                <div className="flex items-center gap-3 rounded-2xl border border-[#737AFF]/50 bg-[#514AD7]/50 px-6 py-2.5">
                  <Clock className={`h-8 w-8 ${secondsLeft <= 5 ? 'text-rose-400 animate-pulse' : 'text-white'}`} />
                  <span className="font-mono text-4xl font-extrabold">{secondsLeft}s</span>
                </div>
              </div>
            </div>

            <div className="grid grid-cols-1 items-center gap-6 rounded-3xl border border-white/15 bg-white p-8 text-[#1A1A2E] shadow-2xl lg:grid-cols-12">
              <div className={question.imageUrl ? 'lg:col-span-8' : 'lg:col-span-10'}>
                <h2 className="font-display text-3xl font-extrabold leading-tight md:text-4xl">
                  {question.prompt}
                </h2>
              </div>
              {question.imageUrl ? (
                <div className="lg:col-span-4 flex justify-center">
                  <img
                    src={question.imageUrl}
                    alt="Question visual"
                    className="max-h-56 rounded-2xl object-contain"
                  />
                </div>
              ) : (
                <div className="lg:col-span-2 flex justify-end">
                  <Mascot mood="curious" size="md" />
                </div>
              )}
            </div>

            <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
              {question.options.map((opt, idx) => (
                <div
                  key={opt.id}
                  className="flex items-center gap-4 rounded-2xl border border-white/20 bg-white/10 px-6 py-5 backdrop-blur-md"
                >
                  <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl bg-[#6C63FF] font-mono text-2xl font-bold text-white">
                    {String.fromCharCode(65 + idx)}
                  </span>
                  <span className="font-display text-2xl font-bold text-white">{opt.label}</span>
                </div>
              ))}
            </div>
          </motion.div>
        )}

        {status === 'LIVE' && phase === 'QUESTION_CLOSED' && closedData && (
          <motion.div
            initial={{ opacity: 0, scale: 0.96 }}
            animate={{ opacity: 1, scale: 1 }}
            className="mx-auto w-full max-w-5xl rounded-3xl border border-white/15 bg-white/10 p-8 backdrop-blur-md"
          >
            <div className="mb-6 flex items-center justify-between">
              <div className="flex items-center gap-3">
                <CheckCircle2 className="h-9 w-9 text-emerald-400" />
                <div>
                  <h2 className="font-display text-3xl font-extrabold text-white">Answer Distribution</h2>
                  <p className="text-sm text-[#C8BEFF]">{closedData.totalAnswers} total responses</p>
                </div>
              </div>
              <Mascot mood="happy" size="sm" />
            </div>

            <div className="space-y-4">
              {closedData.distribution.map((item, idx) => {
                const pct = closedData.totalAnswers > 0 ? Math.round((item.count / closedData.totalAnswers) * 100) : 0;
                const widthPct = Math.round((item.count / maxCount) * 100);
                return (
                  <div
                    key={item.optionId}
                    className={`rounded-2xl border p-4 ${
                      item.isCorrect
                        ? 'border-emerald-400 bg-emerald-500/20'
                        : 'border-white/15 bg-white/5 opacity-80'
                    }`}
                  >
                    <div className="mb-2 flex items-center justify-between text-lg font-bold">
                      <span className="flex items-center gap-2">
                        <span className="font-mono text-sm opacity-80">{String.fromCharCode(65 + idx)}.</span>
                        {item.label}
                        {item.isCorrect && (
                          <span className="ml-2 rounded-full bg-emerald-400 px-2.5 py-0.5 text-xs font-extrabold text-[#06002C]">
                            CORRECT
                          </span>
                        )}
                      </span>
                      <span className="font-mono">
                        {item.count} ({pct}%)
                      </span>
                    </div>
                    <div className="h-4 w-full overflow-hidden rounded-full bg-white/10">
                      <motion.div
                        initial={{ width: 0 }}
                        animate={{ width: `${widthPct}%` }}
                        transition={{ duration: 0.6, ease: 'easeOut' }}
                        className={`h-full rounded-full ${
                          item.isCorrect ? 'bg-emerald-400' : 'bg-[#737AFF]'
                        }`}
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          </motion.div>
        )}

        {status === 'LIVE' && phase === 'LEADERBOARD' && (
          <TopFiveBoard entries={top5} title="Current Top 5 Standings" />
        )}

        {status === 'ENDED' && <Podium podium={podium} top5={top5} />}
      </main>

      <footer className="flex items-center justify-between text-xs text-[#C8BEFF]/75">
        <span>MY MiTRAA Technology Private Limited</span>
        <span>Join at {snapshot.joinUrl}</span>
      </footer>
    </div>
  );
};
