import { Route, Routes } from 'react-router-dom';
import { AuthProvider } from './auth/AuthProvider';
import { OfflineBanner } from './components/OfflineBanner';
import { SeasonsPage } from './pages/SeasonsPage';
import { LoginPage } from './pages/LoginPage';
import { SettingsPage } from './pages/SettingsPage';
import { SeasonLayout } from './pages/SeasonLayout';
import { SeasonPage } from './pages/SeasonPage';
import { HouseguestsPage } from './pages/HouseguestsPage';
import { HouseguestPoolPage } from './pages/HouseguestPoolPage';
import { WeekPage } from './pages/WeekPage';
import { HistoryPage } from './pages/HistoryPage';
import { JuryPage } from './pages/JuryPage';
import { HousePage } from './pages/HousePage';
import { RelationshipsPage } from './pages/RelationshipsPage';
import { AlliancesPage } from './pages/AlliancesPage';

export default function App() {
  return (
    <AuthProvider>
      <OfflineBanner />
      <Routes>
        <Route path="/" element={<SeasonsPage />} />
        <Route path="/login" element={<LoginPage />} />
        <Route path="/settings" element={<SettingsPage />} />
        <Route path="/houseguest-pool" element={<HouseguestPoolPage />} />
        <Route path="/seasons/:seasonId" element={<SeasonLayout />}>
          <Route index element={<SeasonPage />} />
          <Route path="houseguests" element={<HouseguestsPage />} />
          <Route path="house" element={<HousePage />} />
          <Route path="relationships" element={<RelationshipsPage />} />
          <Route path="alliances" element={<AlliancesPage />} />
          <Route path="week" element={<WeekPage />} />
          <Route path="history" element={<HistoryPage />} />
          <Route path="jury" element={<JuryPage />} />
        </Route>
      </Routes>
    </AuthProvider>
  );
}
