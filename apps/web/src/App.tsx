import React from 'react';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { JoinPage } from './pages/JoinPage';
import { PlayPage } from './pages/PlayPage';
import { ProjectorPage } from './pages/ProjectorPage';
import { AdminLoginPage } from './pages/AdminLoginPage';
import { AdminDashboardPage } from './pages/AdminDashboardPage';
import { AdminEventPage } from './pages/AdminEventPage';

export const App: React.FC = () => {
  return (
    <BrowserRouter>
      <Routes>
        <Route path="/" element={<Navigate to="/join" replace />} />
        <Route path="/join" element={<JoinPage />} />
        <Route path="/play/:sessionId" element={<PlayPage />} />
        <Route path="/projector/:sessionId" element={<ProjectorPage />} />
        <Route path="/admin/login" element={<AdminLoginPage />} />
        <Route path="/admin/dashboard" element={<AdminDashboardPage />} />
        <Route path="/admin/events/:sessionId" element={<AdminEventPage />} />
        <Route path="*" element={<Navigate to="/join" replace />} />
      </Routes>
    </BrowserRouter>
  );
};

export default App;
