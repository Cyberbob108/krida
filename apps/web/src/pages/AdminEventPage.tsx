import React, { useEffect, useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { QRCodeSVG } from 'qrcode.react';
import {
  ArrowLeft,
  Download,
  ExternalLink,
  Pause,
  Play,
  SkipForward,
  Square,
  StopCircle,
  Trophy,
  Users,
} from 'lucide-react';
import {
  EventStatus,
  LeaderboardEntry,
  QuestionClosedPayload,
  QuestionOpenPayload,
  QuestionPhase,
  SOCKET_EVENTS,
} from '@mitraa/shared';
import { BrandLogo } from '../components/BrandLogo';
import { api, ApiError } from '../lib/api';
import { createQuizSocket } from '../lib/socket';

interface HostEventDetail {
  sessionId: string;
  title: string;
  joinPin: string;
  joinUrl: string;
  status: EventStatus;
  phase: QuestionPhase;
  currentQuestionIndex: number;
  totalQuestions: number;
  leaderboardInterval: number;
  participants: Array<{ participantId: string; displayName: string; phoneNumber?: string; totalScore: number }>;
  top5: LeaderboardEntry[];
}

export const AdminEventPage: React.FC = () => {
  const { sessionId } = useParams<{ sessionId: string }>();
  const navigate = useNavigate();

  const [event, setEvent] = useState<HostEventDetail | null>(null);
  const [status, setStatus] = useState<EventStatus>('LOBBY');
  const [phase, setPhase] = useState<QuestionPhase>('IDLE');
  const [participantCount, setParticipantCount] = useState(0);
  const [participants, setParticipants] = useState<Array<{ participantId: string; displayName: string; phoneNumber?: string }>>([]);
  const [currentQuestionIndex, setCurrentQuestionIndex] = useState(-1);
  const [liveAnswerCount, setLiveAnswerCount] = useState(0);
  const [closedData, setClosedData] = useState<QuestionClosedPayload | null>(null);
  const [top5, setTop5] = useState<LeaderboardEntry[]>([]);
  const [projectorUrl, setProjectorUrl] = useState<string>('');
  const [error, setError] = useState('');

  const socketRef = useRef<ReturnType<typeof createQuizSocket> | null>(null);

  useEffect(() => {
    if (!sessionId) return;

    const load = async () => {
      try {
        const detail = await api.get<HostEventDetail>(`/api/events/${sessionId}`);
        setEvent(detail);
        setStatus(detail.status);
        setPhase(detail.phase);
        setCurrentQuestionIndex(detail.currentQuestionIndex);
        setParticipantCount(detail.participants.length);
        setParticipants(detail.participants);
        setTop5(detail.top5);

        const cachedProj = sessionStorage.getItem(`mitraa_proj_${sessionId}`);
        if (cachedProj) {
          setProjectorUrl(`/projector/${sessionId}?token=${cachedProj}`);
        } else {
          const rotated = await api.post<{ projectorToken: string; projectorUrl: string }>(
            `/api/events/${sessionId}/projector-token`,
          );
          sessionStorage.setItem(`mitraa_proj_${sessionId}`, rotated.projectorToken);
          setProjectorUrl(rotated.projectorUrl);
        }

        const socket = createQuizSocket({
          role: 'host',
          sessionId,
        });
        socketRef.current = socket;

        socket.on(SOCKET_EVENTS.EVENT_STATE, (state: any) => {
          setStatus(state.status);
          setPhase(state.phase);
          setCurrentQuestionIndex(state.currentQuestionIndex);
          setParticipantCount(state.participantCount ?? 0);
        });

        socket.on(SOCKET_EVENTS.PARTICIPANT_JOINED, (p: { participantId: string; displayName: string }) => {
          setParticipants((prev) =>
            prev.some((x) => x.participantId === p.participantId) ? prev : [...prev, p],
          );
        });

        socket.on(SOCKET_EVENTS.PARTICIPANT_COUNT, (payload: { count: number }) => {
          setParticipantCount(payload.count);
        });

        socket.on(SOCKET_EVENTS.QUESTION_OPEN, (payload: QuestionOpenPayload) => {
          setStatus('LIVE');
          setPhase('QUESTION_OPEN');
          setCurrentQuestionIndex(payload.question.orderIndex);
          setLiveAnswerCount(0);
          setClosedData(null);
        });

        socket.on(SOCKET_EVENTS.EVENT_PAUSED, () => setStatus('PAUSED'));
        socket.on(SOCKET_EVENTS.EVENT_RESUMED, () => setStatus('LIVE'));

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

        socket.on(SOCKET_EVENTS.EVENT_ENDED, (payload: { top5: LeaderboardEntry[] }) => {
          setStatus('ENDED');
          setPhase('PODIUM');
          setTop5(payload.top5);
        });

        socket.on(SOCKET_EVENTS.ERROR, (err: { message: string }) => {
          setError(err.message);
        });
      } catch (err) {
        if (err instanceof ApiError && err.status === 401) {
          navigate('/admin/login', { replace: true });
        } else {
          setError(err instanceof Error ? err.message : 'Failed to load event.');
        }
      }
    };

    load();
    return () => {
      socketRef.current?.disconnect();
    };
  }, [navigate, sessionId]);

  const emitHost = (evt: string) => {
    setError('');
    socketRef.current?.emit(evt);
  };

  if (!event) {
    return (
      <div className="min-h-screen bg-[#F6F7FB] flex items-center justify-center text-sm text-[#6B6B75]">
        Loading host event console...
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-[#F6F7FB] text-[#1A1A2E]">
      <header className="border-b border-[#EAEAF2] bg-white">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-4 px-4 py-4 sm:px-6">
          <div className="flex items-center gap-4">
            <Link
              to="/admin/dashboard"
              className="inline-flex items-center gap-1 rounded-xl border border-[#EAEAF2] px-3 py-2 text-xs font-bold hover:bg-[#F6F7FB]"
            >
              <ArrowLeft className="h-4 w-4" /> Dashboard
            </Link>
            <BrandLogo variant="light" size="sm" subtitle="LIVE CONTROLLER" />
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {projectorUrl && (
              <a
                href={projectorUrl}
                target="_blank"
                rel="noreferrer"
                className="mitraa-gradient-btn inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-bold text-white"
              >
                <ExternalLink className="h-4 w-4" /> Open Projector Screen
              </a>
            )}
            <a
              href={`/api/events/${event.sessionId}/export?format=csv`}
              className="inline-flex items-center gap-1.5 rounded-xl border border-[#D6D6E8] bg-white px-3.5 py-2 text-xs font-bold hover:bg-[#F6F7FB]"
            >
              <Download className="h-4 w-4 text-[#514AD7]" /> Export CSV
            </a>
            <a
              href={`/api/events/${event.sessionId}/export?format=json`}
              className="inline-flex items-center gap-1.5 rounded-xl border border-[#D6D6E8] bg-white px-3.5 py-2 text-xs font-bold hover:bg-[#F6F7FB]"
            >
              <Download className="h-4 w-4 text-[#514AD7]" /> Export JSON
            </a>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-7xl px-4 py-8 sm:px-6">
        {error && (
          <div role="alert" className="mb-6 rounded-2xl border border-red-200 bg-red-50 px-5 py-3 text-sm text-red-700">
            {error}
          </div>
        )}

        <div className="grid grid-cols-1 gap-8 lg:grid-cols-12">
          {/* Control Panel */}
          <div className="space-y-6 lg:col-span-7">
            <section className="rounded-3xl border border-[#EAEAF2] bg-white p-6 shadow-sm">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <span className="rounded-full bg-[#EDEBFF] px-3 py-1 text-xs font-bold text-[#514AD7]">
                    {status} &middot; {phase}
                  </span>
                  <h1 className="mt-2 font-display text-2xl font-extrabold">{event.title}</h1>
                  <p className="text-sm text-[#6B6B75]">
                    Question {Math.max(0, currentQuestionIndex + 1)} of {event.totalQuestions} &middot; Answers received:{' '}
                    <strong className="font-mono text-[#1A1A2E]">{liveAnswerCount}</strong>
                  </p>
                </div>
                <div className="rounded-2xl bg-[#F6F7FB] px-4 py-3 text-center">
                  <p className="text-[11px] font-bold uppercase text-[#6B6B75]">Connected</p>
                  <p className="flex items-center justify-center gap-1.5 font-mono text-2xl font-extrabold text-[#514AD7]">
                    <Users className="h-5 w-5" /> {participantCount}
                  </p>
                </div>
              </div>

              <div className="mt-6 flex flex-wrap gap-3">
                {status === 'LOBBY' && (
                  <button
                    type="button"
                    onClick={() => emitHost(SOCKET_EVENTS.HOST_START_EVENT)}
                    className="mitraa-gradient-btn inline-flex items-center gap-2 rounded-xl px-5 py-3 text-sm font-bold text-white"
                  >
                    <Play className="h-4 w-4" /> Start Quiz (Question 1)
                  </button>
                )}

                {status === 'LIVE' && phase === 'QUESTION_OPEN' && (
                  <>
                    <button
                      type="button"
                      onClick={() => emitHost(SOCKET_EVENTS.HOST_CLOSE_QUESTION)}
                      className="inline-flex items-center gap-2 rounded-xl bg-indigo-600 px-4 py-3 text-sm font-bold text-white hover:bg-indigo-700"
                    >
                      <Square className="h-4 w-4" /> Close Question Now
                    </button>
                    <button
                      type="button"
                      onClick={() => emitHost(SOCKET_EVENTS.HOST_PAUSE_EVENT)}
                      className="inline-flex items-center gap-2 rounded-xl border border-amber-300 bg-amber-50 px-4 py-3 text-sm font-bold text-amber-800 hover:bg-amber-100"
                    >
                      <Pause className="h-4 w-4" /> Pause
                    </button>
                  </>
                )}

                {status === 'PAUSED' && (
                  <button
                    type="button"
                    onClick={() => emitHost(SOCKET_EVENTS.HOST_RESUME_EVENT)}
                    className="mitraa-gradient-btn inline-flex items-center gap-2 rounded-xl px-5 py-3 text-sm font-bold text-white"
                  >
                    <Play className="h-4 w-4" /> Resume Quiz
                  </button>
                )}

                {status === 'LIVE' && phase !== 'QUESTION_OPEN' && (
                  <>
                    <button
                      type="button"
                      onClick={() => emitHost(SOCKET_EVENTS.HOST_NEXT_QUESTION)}
                      className="mitraa-gradient-btn inline-flex items-center gap-2 rounded-xl px-5 py-3 text-sm font-bold text-white"
                    >
                      <SkipForward className="h-4 w-4" />
                      {currentQuestionIndex + 1 >= event.totalQuestions ? 'Finish & Show Podium' : 'Next Question'}
                    </button>
                    <button
                      type="button"
                      onClick={() => emitHost(SOCKET_EVENTS.HOST_REVEAL_LEADERBOARD)}
                      className={`inline-flex items-center gap-2 rounded-xl px-4 py-3 text-sm font-bold ${
                        closedData?.suggestLeaderboard
                          ? 'bg-amber-400 text-[#1A1A2E] ring-2 ring-amber-300'
                          : 'border border-[#D6D6E8] bg-white text-[#1A1A2E] hover:bg-[#F6F7FB]'
                      }`}
                    >
                      <Trophy className="h-4 w-4" />
                      {closedData?.suggestLeaderboard ? 'Reveal Top-5 Now (Recommended)' : 'Reveal Top-5 Leaderboard'}
                    </button>
                  </>
                )}

                {status !== 'ENDED' && (
                  <button
                    type="button"
                    onClick={() => emitHost(SOCKET_EVENTS.HOST_END_EVENT)}
                    className="inline-flex items-center gap-2 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm font-bold text-red-700 hover:bg-red-100"
                  >
                    <StopCircle className="h-4 w-4" /> End Event
                  </button>
                )}
              </div>
            </section>

            {/* Answer Distribution Stats */}
            {closedData && (
              <section className="rounded-3xl border border-[#EAEAF2] bg-white p-6 shadow-sm">
                <h2 className="font-display text-lg font-extrabold mb-3">
                  Question {closedData.questionNumber} Answer Breakdown ({closedData.totalAnswers} responses)
                </h2>
                <div className="space-y-2.5">
                  {closedData.distribution.map((d) => (
                    <div key={d.optionId} className="flex items-center justify-between rounded-xl bg-[#F6F7FB] px-4 py-2.5 text-sm">
                      <span className={d.isCorrect ? 'font-bold text-emerald-700' : 'font-medium'}>
                        {d.label} {d.isCorrect ? '(Correct)' : ''}
                      </span>
                      <span className="font-mono font-bold">{d.count}</span>
                    </div>
                  ))}
                </div>
              </section>
            )}

            {/* Top 5 Standings */}
            <section className="rounded-3xl border border-[#EAEAF2] bg-white p-6 shadow-sm">
              <h2 className="font-display text-lg font-extrabold mb-3">Current Top 5</h2>
              {top5.length === 0 ? (
                <p className="text-sm text-[#6B6B75]">Scores appear once questions are answered.</p>
              ) : (
                <div className="space-y-2">
                  {top5.map((t) => (
                    <div key={t.participantId} className="flex items-center justify-between rounded-xl bg-[#F6F7FB] px-4 py-2.5 text-sm">
                      <span className="font-bold">
                        #{t.rank} {t.displayName}
                      </span>
                      <span className="font-mono font-bold text-[#514AD7]">{t.totalScore} pts</span>
                    </div>
                  ))}
                </div>
              )}
            </section>
          </div>

          {/* Right Column: QR / PIN + Connected Participants */}
          <div className="space-y-6 lg:col-span-5">
            <section className="rounded-3xl border border-[#EAEAF2] bg-white p-6 text-center shadow-sm">
              <div className="inline-block rounded-2xl border border-[#EAEAF2] bg-white p-3">
                <QRCodeSVG value={event.joinUrl} size={170} fgColor="#1A1A2E" />
              </div>
              <p className="mt-3 text-xs font-bold uppercase tracking-wider text-[#6B6B75]">Event PIN</p>
              <p className="font-mono text-4xl font-extrabold tracking-[0.2em] text-[#514AD7]">
                {event.joinPin}
              </p>
              <p className="mt-1 break-all text-xs text-[#6B6B75]">{event.joinUrl}</p>
            </section>

            <section className="rounded-3xl border border-[#EAEAF2] bg-white p-6 shadow-sm">
              <h2 className="font-display text-lg font-extrabold mb-3">
                Participants ({participantCount})
              </h2>
              <div className="max-h-72 overflow-y-auto flex flex-wrap gap-2">
                {participants.slice(-100).map((p) => (
                  <span
                    key={p.participantId}
                    className="rounded-full bg-[#EDEBFF] px-3 py-1 text-xs font-semibold text-[#514AD7]"
                  >
                    {p.displayName}{p.phoneNumber ? ` · ${p.phoneNumber}` : ''}
                  </span>
                ))}
              </div>
            </section>
          </div>
        </div>
      </main>
    </div>
  );
};
