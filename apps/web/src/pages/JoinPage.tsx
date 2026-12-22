import React, { useState } from 'react';
import { useNavigate, useSearchParams, Link } from 'react-router-dom';
import { motion } from 'framer-motion';
import { ArrowRight, Sparkles, ShieldCheck } from 'lucide-react';
import { BrandLogo } from '../components/BrandLogo';
import { Mascot } from '../components/Mascot';
import { api, ApiError } from '../lib/api';

interface JoinResponse {
  sessionId: string;
  eventTitle: string;
  joinPin: string;
  status: string;
  participantId: string;
  displayName: string;
  participantToken: string;
}

export const JoinPage: React.FC = () => {
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();

  const [pin, setPin] = useState(searchParams.get('pin') || '');
  const [displayName, setDisplayName] = useState('');
  const [phoneNumber, setPhoneNumber] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    const cleanPin = pin.replace(/\D/g, '').slice(0, 6);
    if (cleanPin.length !== 6) {
      setError('Please enter the 6-digit Event PIN.');
      return;
    }
    if (displayName.trim().length < 2) {
      setError('Please enter your name (at least 2 characters).');
      return;
    }
    const cleanPhone = phoneNumber.replace(/[\s\-()]/g, '').trim();
    if (cleanPhone.length > 0 && !/^\+?[0-9]{7,15}$/.test(cleanPhone)) {
      setError('Please enter a valid phone number (7 to 15 digits) or leave it blank.');
      return;
    }

    setLoading(true);
    try {
      const data = await api.post<JoinResponse>('/api/public/join', {
        pin: cleanPin,
        displayName: displayName.trim(),
        ...(cleanPhone ? { phoneNumber: cleanPhone } : {}),
      });
      sessionStorage.setItem('mitraa_participant', JSON.stringify(data));
      navigate(`/play/${data.sessionId}`);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Unable to join event. Please check PIN.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen mitraa-cosmos-bg flex flex-col justify-between px-4 py-6 text-white">
      <header className="mx-auto flex w-full max-w-5xl items-center justify-between">
        <BrandLogo variant="dark" size="sm" />
        <Link
          to="/admin/login"
          className="rounded-xl border border-white/15 bg-white/10 px-3.5 py-2 text-xs font-semibold text-[#D8DBFF] hover:bg-white/20 transition"
        >
          Host Login
        </Link>
      </header>

      <main className="mx-auto my-8 w-full max-w-md">
        <motion.div
          initial={{ opacity: 0, y: 18 }}
          animate={{ opacity: 1, y: 0 }}
          className="rounded-3xl border border-white/15 bg-white/95 p-6 text-[#1A1A2E] shadow-2xl sm:p-8"
        >
          <div className="flex flex-col items-center text-center">
            <Mascot mood="wink" size="md" caption="Ready to play?" />
            <h1 className="mt-4 font-display text-2xl font-extrabold text-[#1A1A2E] sm:text-3xl">
              Join Live Event Quiz
            </h1>
            <p className="mt-1 text-sm text-[#6B6B75]">
              Enter the 6-digit PIN from the event screen and your name (phone optional).
            </p>
          </div>

          <form onSubmit={handleSubmit} className="mt-6 space-y-4">
            <div>
              <label htmlFor="pin-input" className="block text-xs font-bold uppercase tracking-wider text-[#514AD7]">
                Event PIN
              </label>
              <input
                id="pin-input"
                type="text"
                inputMode="numeric"
                maxLength={6}
                placeholder="123456"
                value={pin}
                onChange={(e) => setPin(e.target.value.replace(/\D/g, '').slice(0, 6))}
                className="mt-1.5 w-full rounded-2xl border-2 border-[#EAEAF2] bg-[#F6F7FB] px-4 py-3.5 text-center font-mono text-2xl font-bold tracking-[0.35em] text-[#1A1A2E] focus:border-[#514AD7] focus:bg-white focus:outline-none"
                required
              />
            </div>

            <div>
              <label htmlFor="name-input" className="block text-xs font-bold uppercase tracking-wider text-[#514AD7]">
                Your Display Name
              </label>
              <input
                id="name-input"
                type="text"
                maxLength={30}
                placeholder="e.g. Aarav"
                value={displayName}
                onChange={(e) => setDisplayName(e.target.value)}
                className="mt-1.5 w-full rounded-2xl border-2 border-[#EAEAF2] bg-[#F6F7FB] px-4 py-3.5 text-base font-semibold text-[#1A1A2E] focus:border-[#514AD7] focus:bg-white focus:outline-none"
                required
              />
            </div>

            <div>
              <label htmlFor="phone-input" className="block text-xs font-bold uppercase tracking-wider text-[#514AD7]">
                Phone Number <span className="font-normal text-[#6B6B75] normal-case">(Optional)</span>
              </label>
              <input
                id="phone-input"
                type="tel"
                inputMode="tel"
                maxLength={20}
                placeholder="e.g. +91 98765 43210"
                value={phoneNumber}
                onChange={(e) => setPhoneNumber(e.target.value)}
                className="mt-1.5 w-full rounded-2xl border-2 border-[#EAEAF2] bg-[#F6F7FB] px-4 py-3.5 text-base font-semibold text-[#1A1A2E] focus:border-[#514AD7] focus:bg-white focus:outline-none"
              />
            </div>

            {error && (
              <div
                role="alert"
                className="rounded-xl border border-red-200 bg-red-50 px-4 py-2.5 text-sm font-medium text-red-700"
              >
                {error}
              </div>
            )}

            <button
              type="submit"
              disabled={loading}
              className="mitraa-gradient-btn flex w-full items-center justify-center gap-2 rounded-2xl px-6 py-4 text-base font-bold text-white shadow-mitraa disabled:opacity-60"
            >
              {loading ? 'Joining...' : 'Enter Quiz Arena'}
              <ArrowRight className="h-5 w-5" />
            </button>
          </form>

          <div className="mt-5 flex items-center justify-center gap-2 text-xs text-[#6B6B75]">
            <ShieldCheck className="h-4 w-4 text-[#514AD7]" />
            <span>No account required &middot; Phone number stays private to event hosts</span>
          </div>
        </motion.div>
      </main>

      <footer className="mx-auto flex w-full max-w-5xl items-center justify-center gap-2 text-xs text-[#C8BEFF]/80">
        <Sparkles className="h-3.5 w-3.5" />
        <span>Powered by MY MiTRAA Technology Private Limited</span>
      </footer>
    </div>
  );
};
