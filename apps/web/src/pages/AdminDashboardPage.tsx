import React, { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Download,
  Edit3,
  Eye,
  FileSpreadsheet,
  LogOut,
  Play,
  Plus,
  Trash2,
  Upload,
  CheckCircle2,
  X,
} from 'lucide-react';
import { QuestionType } from '@mitraa/shared';
import { BrandLogo } from '../components/BrandLogo';
import { Mascot } from '../components/Mascot';
import { api, ApiError } from '../lib/api';

interface QuizSummary {
  id: string;
  title: string;
  description: string;
  scoringMinRatio: number;
  leaderboardInterval: number;
  questionCount: number;
}

interface QuestionItem {
  id: string;
  questionType: QuestionType;
  prompt: string;
  imageUrl: string | null;
  timeLimitSec: number;
  basePoints: number;
  orderIndex: number;
  options: Array<{ id: string; label: string; isCorrect: boolean; optionIndex: number }>;
}

interface QuizDetail extends QuizSummary {
  questions: QuestionItem[];
}

interface EventSummary {
  sessionId: string;
  title: string;
  joinPin: string;
  status: string;
  participantCount: number;
}

export const AdminDashboardPage: React.FC = () => {
  const navigate = useNavigate();
  const [userEmail, setUserEmail] = useState('');
  const [quizzes, setQuizzes] = useState<QuizSummary[]>([]);
  const [events, setEvents] = useState<EventSummary[]>([]);
  const [selectedQuiz, setSelectedQuiz] = useState<QuizDetail | null>(null);
  const [previewOpen, setPreviewOpen] = useState(false);
  const [bulkOpen, setBulkOpen] = useState(false);
  const [bulkText, setBulkText] = useState('');
  const [bulkLoading, setBulkLoading] = useState(false);
  const [bulkError, setBulkError] = useState('');
  const [error, setError] = useState('');

  // Create/Edit Quiz form
  const [quizTitle, setQuizTitle] = useState('');
  const [quizDesc, setQuizDesc] = useState('');
  const [leaderboardInterval, setLeaderboardInterval] = useState(3);
  const [scoringMinRatio, setScoringMinRatio] = useState(0.5);

  // Add/Edit Question form
  const [editingQuestionId, setEditingQuestionId] = useState<string | null>(null);
  const [questionType, setQuestionType] = useState<QuestionType>('MULTIPLE_CHOICE');
  const [prompt, setPrompt] = useState('');
  const [imageUrl, setImageUrl] = useState('');
  const [timeLimitSec, setTimeLimitSec] = useState(20);
  const [basePoints, setBasePoints] = useState(1000);
  const [options, setOptions] = useState<Array<{ label: string; isCorrect: boolean }>>([
    { label: '', isCorrect: true },
    { label: '', isCorrect: false },
    { label: '', isCorrect: false },
    { label: '', isCorrect: false },
  ]);

  const loadAll = async () => {
    try {
      const me = await api.get<{ user: { email: string } }>('/api/auth/me');
      setUserEmail(me.user.email);
      const [qList, eList] = await Promise.all([
        api.get<QuizSummary[]>('/api/quizzes'),
        api.get<EventSummary[]>('/api/events'),
      ]);
      setQuizzes(qList);
      setEvents(eList);
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        navigate('/admin/login', { replace: true });
      }
    }
  };

  useEffect(() => {
    loadAll();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const selectQuiz = async (quizId: string) => {
    const detail = await api.get<QuizDetail>(`/api/quizzes/${quizId}`);
    setSelectedQuiz(detail);
    setEditingQuestionId(null);
  };

  const handleCreateQuiz = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    try {
      const created = await api.post<QuizSummary>('/api/quizzes', {
        title: quizTitle,
        description: quizDesc,
        leaderboardInterval,
        scoringMinRatio,
      });
      setQuizTitle('');
      setQuizDesc('');
      await loadAll();
      await selectQuiz(created.id);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Failed to create quiz.');
    }
  };

  const handleDeleteQuiz = async (quizId: string) => {
    setError('');
    try {
      await api.delete(`/api/quizzes/${quizId}`);
      if (selectedQuiz?.id === quizId) setSelectedQuiz(null);
      await loadAll();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Failed to delete quiz.');
    }
  };

  const handleTypeChange = (nextType: QuestionType) => {
    setQuestionType(nextType);
    if (nextType === 'TRUE_FALSE') {
      setOptions([
        { label: 'True', isCorrect: true },
        { label: 'False', isCorrect: false },
      ]);
    } else {
      setOptions([
        { label: '', isCorrect: true },
        { label: '', isCorrect: false },
        { label: '', isCorrect: false },
        { label: '', isCorrect: false },
      ]);
    }
  };

  const resetQuestionForm = () => {
    setEditingQuestionId(null);
    setPrompt('');
    setImageUrl('');
    setTimeLimitSec(20);
    setBasePoints(1000);
    handleTypeChange('MULTIPLE_CHOICE');
  };

  const handleSaveQuestion = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedQuiz) return;
    setError('');
    const activeOptions =
      questionType === 'TRUE_FALSE'
        ? options.slice(0, 2)
        : options.filter((o) => o.label.trim().length > 0);

    try {
      if (editingQuestionId) {
        await api.put(`/api/quizzes/${selectedQuiz.id}/questions/${editingQuestionId}`, {
          questionType,
          prompt,
          imageUrl: imageUrl.trim() || null,
          timeLimitSec,
          basePoints,
          options: activeOptions,
        });
      } else {
        await api.post(`/api/quizzes/${selectedQuiz.id}/questions`, {
          questionType,
          prompt,
          imageUrl: imageUrl.trim() || null,
          timeLimitSec,
          basePoints,
          options: activeOptions,
        });
      }
      resetQuestionForm();
      await selectQuiz(selectedQuiz.id);
      await loadAll();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Failed to save question.');
    }
  };

  const startEditQuestion = (q: QuestionItem) => {
    setEditingQuestionId(q.id);
    setQuestionType(q.questionType);
    setPrompt(q.prompt);
    setImageUrl(q.imageUrl || '');
    setTimeLimitSec(q.timeLimitSec);
    setBasePoints(q.basePoints);
    setOptions(q.options.map((o) => ({ label: o.label, isCorrect: o.isCorrect })));
  };

  const handleDeleteQuestion = async (questionId: string) => {
    if (!selectedQuiz) return;
    await api.delete(`/api/quizzes/${selectedQuiz.id}/questions/${questionId}`);
    await selectQuiz(selectedQuiz.id);
    await loadAll();
  };

  const handleImageUpload = async (file: File) => {
    const fd = new FormData();
    fd.append('file', file);
    try {
      const res = await api.post<{ imageUrl: string }>('/api/quizzes/upload-image', fd);
      setImageUrl(res.imageUrl);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Image upload failed.');
    }
  };

  const handleLaunchEvent = async (quizId: string) => {
    setError('');
    try {
      const launched = await api.post<{ sessionId: string; projectorToken: string }>('/api/events', {
        quizId,
      });
      sessionStorage.setItem(`mitraa_proj_${launched.sessionId}`, launched.projectorToken);
      navigate(`/admin/events/${launched.sessionId}`);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not launch event.');
    }
  };

  const handleLogout = async () => {
    await api.post('/api/auth/logout');
    navigate('/admin/login');
  };

  const parseCsvLine = (line: string): string[] => {
    const out: string[] = [];
    let cur = '';
    let inQuotes = false;
    for (let i = 0; i < line.length; i++) {
      const ch = line[i];
      if (ch === '"') {
        if (inQuotes && line[i + 1] === '"') {
          cur += '"';
          i++;
        } else {
          inQuotes = !inQuotes;
        }
      } else if (ch === ',' && !inQuotes) {
        out.push(cur.trim());
        cur = '';
      } else {
        cur += ch;
      }
    }
    out.push(cur.trim());
    return out;
  };

  const parseBulkQuestions = (raw: string) => {
    const trimmed = raw.trim();
    if (!trimmed) throw new Error('Please paste CSV or JSON questions or upload a file.');
    if (trimmed.startsWith('[') || trimmed.startsWith('{')) {
      const parsed = JSON.parse(trimmed);
      return Array.isArray(parsed) ? parsed : parsed.questions;
    }
    const lines = trimmed.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
    const startIdx = lines[0].toLowerCase().startsWith('prompt,') ? 1 : 0;
    const questions = [];
    for (let i = startIdx; i < lines.length; i++) {
      const cols = parseCsvLine(lines[i]);
      const [qPrompt, qTypeRaw, timerRaw, ptsRaw, optA, optB, optC, optD, correctRaw] = cols;
      if (!qPrompt) continue;
      const qType: QuestionType =
        (qTypeRaw || '').toUpperCase() === 'TRUE_FALSE' ? 'TRUE_FALSE' : 'MULTIPLE_CHOICE';
      const rawOpts = qType === 'TRUE_FALSE' ? [optA || 'True', optB || 'False'] : [optA, optB, optC, optD].filter(Boolean);
      const corrUpper = (correctRaw || 'A').trim().toUpperCase();
      const corrMap: Record<string, number> = { A: 0, B: 1, C: 2, D: 3, '1': 0, '2': 1, '3': 2, '4': 3 };
      let corrIdx = corrMap[corrUpper];
      if (corrIdx === undefined) {
        corrIdx = rawOpts.findIndex((o) => o.trim().toUpperCase() === corrUpper);
      }
      if (corrIdx < 0 || corrIdx >= rawOpts.length) {
        throw new Error(`Row ${i + 1}: invalid correct answer "${correctRaw}"`);
      }
      questions.push({
        questionType: qType,
        prompt: qPrompt,
        timeLimitSec: Number(timerRaw) || 20,
        basePoints: Number(ptsRaw) || 1000,
        options: rawOpts.map((label, idx) => ({ label, isCorrect: idx === corrIdx })),
      });
    }
    return questions;
  };

  const handleBulkImport = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedQuiz) return;
    setBulkError('');
    setBulkLoading(true);
    try {
      const questions = parseBulkQuestions(bulkText);
      await api.post(`/api/quizzes/${selectedQuiz.id}/questions/bulk`, { questions });
      setBulkText('');
      setBulkOpen(false);
      await selectQuiz(selectedQuiz.id);
      await loadAll();
    } catch (err) {
      setBulkError(err instanceof Error ? err.message : 'Bulk import failed.');
    } finally {
      setBulkLoading(false);
    }
  };

  const downloadCsvTemplate = () => {
    const sample = [
      'prompt,type,timeLimitSec,basePoints,optionA,optionB,optionC,optionD,correct',
      '"What is MY MiTRAA\'s signature brand color?",MULTIPLE_CHOICE,20,1000,Purple,Orange,Green,Gray,A',
      '"Server-side scoring prevents client tampering.",TRUE_FALSE,15,1000,True,False,,,A',
    ].join('\n');
    const blob = new Blob([sample], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'mitraa-quiz-template.csv';
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="min-h-screen bg-[#F6F7FB] text-[#1A1A2E]">
      {/* Header */}
      <header className="border-b border-[#EAEAF2] bg-white">
        <div className="mx-auto flex max-w-7xl items-center justify-between px-4 py-4 sm:px-6">
          <BrandLogo variant="light" size="sm" subtitle="HOST DASHBOARD" />
          <div className="flex items-center gap-4">
            <span className="hidden text-sm font-medium text-[#6B6B75] sm:inline">{userEmail}</span>
            <button
              type="button"
              onClick={handleLogout}
              className="inline-flex items-center gap-1.5 rounded-xl border border-[#EAEAF2] px-3.5 py-2 text-xs font-bold text-[#1A1A2E] hover:bg-[#F6F7FB]"
            >
              <LogOut className="h-4 w-4" />
              Logout
            </button>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-7xl px-4 py-8 sm:px-6">
        {error && (
          <div role="alert" className="mb-6 rounded-2xl border border-red-200 bg-red-50 px-5 py-3 text-sm font-medium text-red-700">
            {error}
          </div>
        )}

        <div className="grid grid-cols-1 gap-8 lg:grid-cols-12">
          {/* Left Column: Create Quiz + Quiz List + Recent Events */}
          <div className="space-y-6 lg:col-span-5">
            <section className="rounded-3xl border border-[#EAEAF2] bg-white p-6 shadow-sm">
              <div className="flex items-center gap-3 mb-4">
                <Mascot mood="badge" size="xs" />
                <div>
                  <h2 className="font-display text-lg font-extrabold">Create New Quiz</h2>
                  <p className="text-xs text-[#6B6B75]">Configure scoring & leaderboard cadence</p>
                </div>
              </div>

              <form onSubmit={handleCreateQuiz} className="space-y-3">
                <input
                  type="text"
                  required
                  placeholder="Quiz Title (e.g., MY MiTRAA Tech Summit Trivia)"
                  value={quizTitle}
                  onChange={(e) => setQuizTitle(e.target.value)}
                  className="w-full rounded-xl border border-[#D6D6E8] bg-[#F6F7FB] px-3.5 py-2.5 text-sm font-semibold focus:border-[#514AD7] focus:bg-white focus:outline-none"
                />
                <textarea
                  rows={2}
                  placeholder="Short description (optional)"
                  value={quizDesc}
                  onChange={(e) => setQuizDesc(e.target.value)}
                  className="w-full rounded-xl border border-[#D6D6E8] bg-[#F6F7FB] px-3.5 py-2 text-sm focus:border-[#514AD7] focus:bg-white focus:outline-none"
                />
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-[11px] font-bold uppercase text-[#514AD7]">
                      Top-5 Every N Qs
                    </label>
                    <input
                      type="number"
                      min={1}
                      max={20}
                      value={leaderboardInterval}
                      onChange={(e) => setLeaderboardInterval(Number(e.target.value))}
                      className="mt-1 w-full rounded-xl border border-[#D6D6E8] px-3 py-2 text-sm font-mono"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-bold uppercase text-[#514AD7]">
                      Min Speed Ratio
                    </label>
                    <input
                      type="number"
                      step={0.1}
                      min={0.1}
                      max={0.9}
                      value={scoringMinRatio}
                      onChange={(e) => setScoringMinRatio(Number(e.target.value))}
                      className="mt-1 w-full rounded-xl border border-[#D6D6E8] px-3 py-2 text-sm font-mono"
                    />
                  </div>
                </div>
                <button
                  type="submit"
                  className="mitraa-gradient-btn flex w-full items-center justify-center gap-2 rounded-xl px-4 py-2.5 text-sm font-bold text-white"
                >
                  <Plus className="h-4 w-4" /> Create Quiz
                </button>
              </form>
            </section>

            <section className="rounded-3xl border border-[#EAEAF2] bg-white p-6 shadow-sm">
              <h2 className="font-display text-lg font-extrabold mb-4">Your Quizzes</h2>
              {quizzes.length === 0 ? (
                <p className="text-sm text-[#6B6B75]">No quizzes yet. Create your first quiz above.</p>
              ) : (
                <div className="space-y-3">
                  {quizzes.map((q) => (
                    <div
                      key={q.id}
                      className={`rounded-2xl border p-4 transition ${
                        selectedQuiz?.id === q.id
                          ? 'border-[#514AD7] bg-[#EDEBFF]/50'
                          : 'border-[#EAEAF2] hover:border-[#737AFF]'
                      }`}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <button
                          type="button"
                          onClick={() => selectQuiz(q.id)}
                          className="text-left flex-1"
                        >
                          <p className="font-bold text-[#1A1A2E]">{q.title}</p>
                          <p className="text-xs text-[#6B6B75]">
                            {q.questionCount} question{q.questionCount === 1 ? '' : 's'} &middot; Top-5 every {q.leaderboardInterval} Qs
                          </p>
                        </button>
                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => handleLaunchEvent(q.id)}
                            title="Launch Live Event"
                            className="inline-flex items-center gap-1 rounded-lg bg-[#514AD7] px-2.5 py-1.5 text-xs font-bold text-white hover:bg-[#423BC0]"
                          >
                            <Play className="h-3.5 w-3.5" /> Launch
                          </button>
                          <button
                            type="button"
                            onClick={() => handleDeleteQuiz(q.id)}
                            title="Delete Quiz"
                            className="rounded-lg p-1.5 text-[#6B6B75] hover:bg-red-50 hover:text-red-600"
                          >
                            <Trash2 className="h-4 w-4" />
                          </button>
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </section>

            <section className="rounded-3xl border border-[#EAEAF2] bg-white p-6 shadow-sm">
              <h2 className="font-display text-lg font-extrabold mb-3">Recent Events</h2>
              {events.length === 0 ? (
                <p className="text-sm text-[#6B6B75]">Launch a quiz to start an event session.</p>
              ) : (
                <div className="space-y-2.5">
                  {events.slice(0, 6).map((ev) => (
                    <button
                      key={ev.sessionId}
                      type="button"
                      onClick={() => navigate(`/admin/events/${ev.sessionId}`)}
                      className="flex w-full items-center justify-between rounded-xl border border-[#EAEAF2] px-4 py-3 text-left hover:border-[#514AD7]"
                    >
                      <div>
                        <p className="text-sm font-bold">{ev.title}</p>
                        <p className="text-xs text-[#6B6B75]">
                          PIN <span className="font-mono font-bold text-[#514AD7]">{ev.joinPin}</span> &middot; {ev.participantCount} players
                        </p>
                      </div>
                      <span className="rounded-full bg-[#EDEBFF] px-2.5 py-1 text-[11px] font-bold text-[#514AD7]">
                        {ev.status}
                      </span>
                    </button>
                  ))}
                </div>
              )}
            </section>
          </div>

          {/* Right Column: Question Builder & Preview */}
          <div className="lg:col-span-7">
            {!selectedQuiz ? (
              <div className="flex h-full min-h-[420px] flex-col items-center justify-center rounded-3xl border border-dashed border-[#D6D6E8] bg-white p-10 text-center">
                <Mascot mood="curious" size="lg" />
                <h2 className="mt-4 font-display text-xl font-bold">Select or Create a Quiz</h2>
                <p className="mt-1 max-w-sm text-sm text-[#6B6B75]">
                  Add Multiple Choice or True/False questions, configure timers and points, preview everything, and launch your live event!
                </p>
              </div>
            ) : (
              <div className="space-y-6">
                <div className="flex flex-wrap items-center justify-between gap-3 rounded-3xl border border-[#EAEAF2] bg-white p-6 shadow-sm">
                  <div>
                    <h2 className="font-display text-2xl font-extrabold">{selectedQuiz.title}</h2>
                    <p className="text-sm text-[#6B6B75]">{selectedQuiz.description || 'Ready for question editing'}</p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setBulkOpen(true)}
                      className="inline-flex items-center gap-1.5 rounded-xl border border-[#D6D6E8] px-4 py-2 text-sm font-bold text-[#1A1A2E] hover:bg-[#F6F7FB]"
                    >
                      <FileSpreadsheet className="h-4 w-4 text-[#514AD7]" /> Bulk Import
                    </button>
                    <button
                      type="button"
                      onClick={() => setPreviewOpen(true)}
                      className="inline-flex items-center gap-1.5 rounded-xl border border-[#D6D6E8] px-4 py-2 text-sm font-bold text-[#1A1A2E] hover:bg-[#F6F7FB]"
                    >
                      <Eye className="h-4 w-4 text-[#514AD7]" /> Preview Quiz
                    </button>
                    <button
                      type="button"
                      onClick={() => handleLaunchEvent(selectedQuiz.id)}
                      className="mitraa-gradient-btn inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-sm font-bold text-white"
                    >
                      <Play className="h-4 w-4" /> Launch Event
                    </button>
                  </div>
                </div>

                {/* Add / Edit Question Form */}
                <form
                  onSubmit={handleSaveQuestion}
                  className="rounded-3xl border border-[#EAEAF2] bg-white p-6 shadow-sm space-y-4"
                >
                  <div className="flex items-center justify-between">
                    <h3 className="font-display text-lg font-extrabold">
                      {editingQuestionId ? 'Edit Question' : 'Add Question'}
                    </h3>
                    {editingQuestionId && (
                      <button
                        type="button"
                        onClick={resetQuestionForm}
                        className="text-xs font-bold text-[#6B6B75] hover:text-[#1A1A2E]"
                      >
                        Cancel Edit
                      </button>
                    )}
                  </div>

                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                    <div>
                      <label className="block text-[11px] font-bold uppercase text-[#514AD7]">Type</label>
                      <select
                        value={questionType}
                        onChange={(e) => handleTypeChange(e.target.value as QuestionType)}
                        className="mt-1 w-full rounded-xl border border-[#D6D6E8] bg-[#F6F7FB] px-3 py-2 text-sm font-semibold"
                      >
                        <option value="MULTIPLE_CHOICE">Multiple Choice</option>
                        <option value="TRUE_FALSE">True / False</option>
                      </select>
                    </div>
                    <div>
                      <label className="block text-[11px] font-bold uppercase text-[#514AD7]">Timer (sec)</label>
                      <input
                        type="number"
                        min={5}
                        max={180}
                        value={timeLimitSec}
                        onChange={(e) => setTimeLimitSec(Number(e.target.value))}
                        className="mt-1 w-full rounded-xl border border-[#D6D6E8] px-3 py-2 text-sm font-mono"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] font-bold uppercase text-[#514AD7]">Base Points</label>
                      <input
                        type="number"
                        min={100}
                        max={5000}
                        step={100}
                        value={basePoints}
                        onChange={(e) => setBasePoints(Number(e.target.value))}
                        className="mt-1 w-full rounded-xl border border-[#D6D6E8] px-3 py-2 text-sm font-mono"
                      />
                    </div>
                  </div>

                  <div>
                    <label className="block text-[11px] font-bold uppercase text-[#514AD7]">Question Prompt</label>
                    <input
                      type="text"
                      required
                      placeholder="Enter your question..."
                      value={prompt}
                      onChange={(e) => setPrompt(e.target.value)}
                      className="mt-1 w-full rounded-xl border border-[#D6D6E8] bg-[#F6F7FB] px-3.5 py-2.5 text-sm font-semibold focus:border-[#514AD7] focus:bg-white focus:outline-none"
                    />
                  </div>

                  <div className="flex flex-wrap items-center gap-3">
                    <input
                      type="text"
                      placeholder="Optional image URL (https://... or uploaded)"
                      value={imageUrl}
                      onChange={(e) => setImageUrl(e.target.value)}
                      className="flex-1 min-w-[200px] rounded-xl border border-[#D6D6E8] px-3.5 py-2 text-sm"
                    />
                    <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl border border-[#D6D6E8] bg-[#F6F7FB] px-3.5 py-2 text-xs font-bold text-[#514AD7] hover:bg-[#EDEBFF]">
                      <Upload className="h-4 w-4" /> Upload Image
                      <input
                        type="file"
                        accept="image/png,image/jpeg,image/webp"
                        className="hidden"
                        onChange={(e) => {
                          const file = e.target.files?.[0];
                          if (file) handleImageUpload(file);
                        }}
                      />
                    </label>
                  </div>

                  <div className="space-y-2">
                    <label className="block text-[11px] font-bold uppercase text-[#514AD7]">
                      Answer Options (select the correct one)
                    </label>
                    {options.map((opt, idx) => (
                      <div key={idx} className="flex items-center gap-2">
                        <input
                          type="radio"
                          name="correctOption"
                          checked={opt.isCorrect}
                          onChange={() =>
                            setOptions(options.map((o, i) => ({ ...o, isCorrect: i === idx })))
                          }
                          className="h-4 w-4 accent-[#514AD7]"
                        />
                        <input
                          type="text"
                          required={idx < 2}
                          readOnly={questionType === 'TRUE_FALSE'}
                          placeholder={`Option ${String.fromCharCode(65 + idx)}${idx >= 2 ? ' (optional)' : ''}`}
                          value={opt.label}
                          onChange={(e) =>
                            setOptions(
                              options.map((o, i) => (i === idx ? { ...o, label: e.target.value } : o)),
                            )
                          }
                          className="flex-1 rounded-xl border border-[#D6D6E8] px-3 py-2 text-sm"
                        />
                      </div>
                    ))}
                  </div>

                  <button
                    type="submit"
                    className="mitraa-gradient-btn inline-flex items-center gap-2 rounded-xl px-5 py-2.5 text-sm font-bold text-white"
                  >
                    <Plus className="h-4 w-4" />
                    {editingQuestionId ? 'Update Question' : 'Add Question to Quiz'}
                  </button>
                </form>

                {/* Questions List */}
                <div className="space-y-3">
                  {selectedQuiz.questions.map((q, idx) => (
                    <div
                      key={q.id}
                      className="rounded-2xl border border-[#EAEAF2] bg-white p-5 shadow-sm"
                    >
                      <div className="flex items-start justify-between gap-3">
                        <div>
                          <span className="text-xs font-bold uppercase text-[#514AD7]">
                            Q{idx + 1} &middot; {q.questionType === 'TRUE_FALSE' ? 'True/False' : 'Multiple Choice'} &middot; {q.timeLimitSec}s &middot; {q.basePoints} pts
                          </span>
                          <p className="mt-1 font-bold text-[#1A1A2E]">{q.prompt}</p>
                        </div>
                        <div className="flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => startEditQuestion(q)}
                            className="rounded-lg p-1.5 text-[#6B6B75] hover:bg-[#EDEBFF] hover:text-[#514AD7]"
                          >
                            <Edit3 className="h-4 w-4" />
                          </button>
                          <button
                            type="button"
                            onClick={() => handleDeleteQuestion(q.id)}
                            className="rounded-lg p-1.5 text-[#6B6B75] hover:bg-red-50 hover:text-red-600"
                          >
                            <Trash2 className="h-4 w-4" />
                          </button>
                        </div>
                      </div>
                      <div className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-2">
                        {q.options.map((o, oIdx) => (
                          <div
                            key={o.id}
                            className={`flex items-center gap-2 rounded-xl px-3 py-2 text-xs font-semibold ${
                              o.isCorrect
                                ? 'bg-emerald-50 text-emerald-800 border border-emerald-200'
                                : 'bg-[#F6F7FB] text-[#6B6B75]'
                            }`}
                          >
                            {o.isCorrect && <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600 shrink-0" />}
                            <span>
                              {String.fromCharCode(65 + oIdx)}. {o.label}
                            </span>
                          </div>
                        ))}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        </div>
      </main>

      {/* Bulk Import Modal */}
      {bulkOpen && selectedQuiz && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-sm">
          <form
            onSubmit={handleBulkImport}
            className="max-h-[88vh] w-full max-w-2xl overflow-y-auto rounded-3xl bg-white p-6 shadow-2xl space-y-4"
          >
            <div className="flex items-center justify-between border-b border-[#EAEAF2] pb-4">
              <div>
                <h3 className="font-display text-xl font-extrabold">Bulk Import Questions (CSV / JSON)</h3>
                <p className="text-xs text-[#6B6B75]">
                  Import up to 100 questions at once into {selectedQuiz.title}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setBulkOpen(false)}
                className="rounded-xl p-2 hover:bg-[#F6F7FB]"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="flex flex-wrap items-center gap-3">
              <button
                type="button"
                onClick={downloadCsvTemplate}
                className="inline-flex items-center gap-1.5 rounded-xl border border-[#D6D6E8] bg-[#F6F7FB] px-3.5 py-2 text-xs font-bold text-[#514AD7] hover:bg-[#EDEBFF]"
              >
                <Download className="h-4 w-4" /> Download CSV Template
              </button>
              <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl border border-[#D6D6E8] bg-[#F6F7FB] px-3.5 py-2 text-xs font-bold text-[#1A1A2E] hover:bg-[#EDEBFF]">
                <Upload className="h-4 w-4 text-[#514AD7]" /> Choose .csv or .json File
                <input
                  type="file"
                  accept=".csv,.json,text/csv,application/json"
                  className="hidden"
                  onChange={async (e) => {
                    const file = e.target.files?.[0];
                    if (file) setBulkText(await file.text());
                  }}
                />
              </label>
            </div>

            <div>
              <p className="mb-1.5 text-xs text-[#6B6B75]">
                CSV Columns: <code>prompt,type,timeLimitSec,basePoints,optionA,optionB,optionC,optionD,correct</code> (correct: <code>A</code>/<code>B</code>/<code>C</code>/<code>D</code>)
              </p>
              <textarea
                rows={9}
                required
                value={bulkText}
                onChange={(e) => setBulkText(e.target.value)}
                placeholder={'prompt,type,timeLimitSec,basePoints,optionA,optionB,optionC,optionD,correct\n"What is 2+2?",MULTIPLE_CHOICE,20,1000,3,4,5,6,B'}
                className="w-full rounded-2xl border border-[#D6D6E8] bg-[#F6F7FB] p-3.5 font-mono text-xs focus:border-[#514AD7] focus:bg-white focus:outline-none"
              />
            </div>

            <div className="flex justify-end gap-2">
              {bulkError && (
                <div role="alert" className="mr-auto rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-xs font-medium text-red-700">
                  {bulkError}
                </div>
              )}
              <button
                type="button"
                onClick={() => {
                  setBulkError('');
                  setBulkOpen(false);
                }}
                className="rounded-xl border border-[#D6D6E8] px-4 py-2.5 text-sm font-bold text-[#6B6B75]"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={bulkLoading}
                className="mitraa-gradient-btn rounded-xl px-5 py-2.5 text-sm font-bold text-white disabled:opacity-60"
              >
                {bulkLoading ? 'Importing...' : 'Import Questions'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Preview Modal */}
      {previewOpen && selectedQuiz && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-sm">
          <div className="max-h-[85vh] w-full max-w-2xl overflow-y-auto rounded-3xl bg-white p-6 shadow-2xl">
            <div className="flex items-center justify-between border-b border-[#EAEAF2] pb-4">
              <div>
                <h3 className="font-display text-xl font-extrabold">Quiz Preview: {selectedQuiz.title}</h3>
                <p className="text-xs text-[#6B6B75]">{selectedQuiz.questions.length} questions configured</p>
              </div>
              <button
                type="button"
                onClick={() => setPreviewOpen(false)}
                className="rounded-xl p-2 hover:bg-[#F6F7FB]"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            <div className="mt-4 space-y-4">
              {selectedQuiz.questions.map((q, idx) => (
                <div key={q.id} className="rounded-2xl border border-[#EAEAF2] p-4">
                  <p className="text-xs font-bold text-[#514AD7]">
                    Question {idx + 1} ({q.timeLimitSec}s &middot; {q.basePoints} pts)
                  </p>
                  <p className="mt-1 font-bold">{q.prompt}</p>
                  {q.imageUrl && (
                    <img src={q.imageUrl} alt="Preview" className="mt-2 max-h-36 rounded-xl object-contain" />
                  )}
                  <ul className="mt-2 space-y-1 text-sm">
                    {q.options.map((o, oIdx) => (
                      <li key={o.id} className={o.isCorrect ? 'font-bold text-emerald-700' : 'text-[#6B6B75]'}>
                        {String.fromCharCode(65 + oIdx)}. {o.label} {o.isCorrect ? '✓' : ''}
                      </li>
                    ))}
                  </ul>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
