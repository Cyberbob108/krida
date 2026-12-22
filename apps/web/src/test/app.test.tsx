import React from 'react';
import { describe, it, expect, beforeEach } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { JoinPage } from '../pages/JoinPage';
import { PlayPage } from '../pages/PlayPage';
import { AdminLoginPage } from '../pages/AdminLoginPage';
import { TopFiveBoard } from '../components/TopFiveBoard';
import { Podium } from '../components/Podium';

describe('MY MiTRAA Live Quiz Frontend & Mobile UI Tests', () => {
  beforeEach(() => {
    sessionStorage.clear();
  });

  it('renders MY MiTRAA branding, official logo, mascot, and PIN/name form on JoinPage', () => {
    render(
      <MemoryRouter initialEntries={['/join?pin=654321']}>
        <Routes>
          <Route path="/join" element={<JoinPage />} />
        </Routes>
      </MemoryRouter>,
    );

    expect(screen.getByAltText('MY MiTRAA Technology')).toBeInTheDocument();
    expect(screen.getByAltText(/MY MiTRAA mascot/i)).toBeInTheDocument();
    const pinInput = screen.getByLabelText(/Event PIN/i) as HTMLInputElement;
    expect(pinInput.value).toBe('654321');
    expect(screen.getByLabelText(/Phone Number/i)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Enter Quiz Arena/i })).toBeInTheDocument();
  });

  it('validates PIN, display name, and phone number before submitting on JoinPage', () => {
    render(
      <MemoryRouter initialEntries={['/join']}>
        <Routes>
          <Route path="/join" element={<JoinPage />} />
        </Routes>
      </MemoryRouter>,
    );

    const pinInput = screen.getByLabelText(/Event PIN/i);
    const nameInput = screen.getByLabelText(/Your Display Name/i);
    const phoneInput = screen.getByLabelText(/Phone Number/i);
    fireEvent.change(pinInput, { target: { value: '123' } });
    fireEvent.change(nameInput, { target: { value: 'A' } });
    fireEvent.submit(screen.getByRole('button', { name: /Enter Quiz Arena/i }).closest('form')!);

    expect(screen.getByRole('alert')).toHaveTextContent(/6-digit Event PIN/i);

    fireEvent.change(pinInput, { target: { value: '123456' } });
    fireEvent.change(nameInput, { target: { value: 'Aarav' } });
    fireEvent.change(phoneInput, { target: { value: '123' } });
    fireEvent.submit(screen.getByRole('button', { name: /Enter Quiz Arena/i }).closest('form')!);

    expect(screen.getByRole('alert')).toHaveTextContent(/valid phone number/i);
  });

  it('renders mobile PlayPage waiting lobby for authenticated participant', () => {
    sessionStorage.setItem(
      'mitraa_participant',
      JSON.stringify({
        sessionId: 'sess-123',
        eventTitle: 'MY MiTRAA Tech Quiz',
        participantId: 'p-1',
        displayName: 'Vikram',
        participantToken: 'tok-abc',
      }),
    );

    render(
      <MemoryRouter initialEntries={['/play/sess-123']}>
        <Routes>
          <Route path="/play/:sessionId" element={<PlayPage />} />
        </Routes>
      </MemoryRouter>,
    );

    expect(screen.getByText('MY MiTRAA Tech Quiz')).toBeInTheDocument();
    expect(screen.getAllByText('Vikram').length).toBeGreaterThanOrEqual(1);
    expect(screen.getByAltText(/MY MiTRAA mascot/i)).toBeInTheDocument();
  });

  it('renders AdminLoginPage with MY MiTRAA branding', () => {
    render(
      <MemoryRouter initialEntries={['/admin/login']}>
        <Routes>
          <Route path="/admin/login" element={<AdminLoginPage />} />
        </Routes>
      </MemoryRouter>,
    );

    expect(screen.getByText('Event Host Sign In')).toBeInTheDocument();
    expect(screen.getByLabelText(/Email Address/i)).toBeInTheDocument();
    expect(screen.getByLabelText(/Password/i)).toBeInTheDocument();
  });

  it('renders TopFiveBoard and Podium with winners clearly visible', () => {
    const entries = [
      { participantId: '1', displayName: 'Ananya', totalScore: 2900, correctCount: 3, totalCorrectTimeMs: 4200, rank: 1 },
      { participantId: '2', displayName: 'Rohan', totalScore: 2650, correctCount: 3, totalCorrectTimeMs: 7100, rank: 2 },
      { participantId: '3', displayName: 'Meera', totalScore: 2100, correctCount: 2, totalCorrectTimeMs: 5300, rank: 3 },
    ];

    const { rerender } = render(<TopFiveBoard entries={entries} />);
    expect(screen.getByText('Ananya')).toBeInTheDocument();
    expect(screen.getByText('2,900')).toBeInTheDocument();

    rerender(<Podium podium={entries} top5={entries} />);
    expect(screen.getByText('MY MiTRAA Quiz Champions')).toBeInTheDocument();
    expect(screen.getByText('Ananya')).toBeInTheDocument();
    expect(screen.getByText('Rohan')).toBeInTheDocument();
    expect(screen.getByText('Meera')).toBeInTheDocument();
  });
});
