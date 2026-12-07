import React, { useState } from 'react';
import { useNavigate, Link } from 'react-router-dom';
import { Lock, ArrowRight } from 'lucide-react';
import { BrandLogo } from '../components/BrandLogo';
import { Mascot } from '../components/Mascot';
import { api, ApiError } from '../lib/api';

export const AdminLoginPage: React.FC = () => {
  const navigate = useNavigate();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setLoading(true);
    try {
      await api.post('/api/auth/login', { email, password });
      navigate('/admin/dashboard');
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Invalid credentials.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#F6F7FB] flex flex-col justify-between px-4 py-6">
      <header className="mx-auto flex w-full max-w-5xl items-center justify-between">
        <BrandLogo variant="light" size="sm" subtitle="HOST PORTAL" />
        <Link to="/join" className="text-sm font-semibold text-[#514AD7] hover:underline">
          Participant Join &rarr;
        </Link>
      </header>

      <main className="mx-auto w-full max-w-md my-8">
        <div className="rounded-3xl border border-[#EAEAF2] bg-white p-8 shadow-mitraa">
          <div className="flex flex-col items-center text-center">
            <Mascot mood="idle" size="md" />
            <h1 className="mt-4 font-display text-2xl font-extrabold text-[#1A1A2E]">
              Event Host Sign In
            </h1>
            <p className="mt-1 text-sm text-[#6B6B75]">
              Manage MY MiTRAA live quizzes, launch events, and view results.
            </p>
          </div>

          <form onSubmit={handleSubmit} className="mt-6 space-y-4">
            <div>
              <label htmlFor="admin-email" className="block text-xs font-bold uppercase tracking-wider text-[#514AD7]">
                Email Address
              </label>
              <input
                id="admin-email"
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="admin@mymitraa.com"
                className="mt-1.5 w-full rounded-xl border border-[#D6D6E8] bg-[#F6F7FB] px-4 py-3 text-sm font-medium focus:border-[#514AD7] focus:bg-white focus:outline-none"
              />
            </div>

            <div>
              <label htmlFor="admin-password" className="block text-xs font-bold uppercase tracking-wider text-[#514AD7]">
                Password
              </label>
              <input
                id="admin-password"
                type="password"
                required
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                className="mt-1.5 w-full rounded-xl border border-[#D6D6E8] bg-[#F6F7FB] px-4 py-3 text-sm font-medium focus:border-[#514AD7] focus:bg-white focus:outline-none"
              />
            </div>

            {error && (
              <div role="alert" className="rounded-xl border border-red-200 bg-red-50 px-4 py-2.5 text-sm text-red-700">
                {error}
              </div>
            )}

            <button
              type="submit"
              disabled={loading}
              className="mitraa-gradient-btn flex w-full items-center justify-center gap-2 rounded-xl px-5 py-3.5 text-sm font-bold text-white shadow-mitraa disabled:opacity-60"
            >
              <Lock className="h-4 w-4" />
              {loading ? 'Signing in...' : 'Sign In to Dashboard'}
              <ArrowRight className="h-4 w-4" />
            </button>
          </form>
        </div>
      </main>

      <footer className="text-center text-xs text-[#6B6B75]">
        MY MiTRAA Technology Private Limited &middot; Secure Admin Console
      </footer>
    </div>
  );
};
