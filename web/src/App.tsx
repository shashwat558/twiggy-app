import { useCallback, useEffect, useState } from "react";
import Login from "./components/Login";
import Chat from "./components/Chat";
import SidePanel from "./components/SidePanel";
import { api, getToken, setToken, type Profile } from "./lib/api";

export default function App() {
  const [profile, setProfile] = useState<Profile | null>(null);
  const [loading, setLoading] = useState(!!getToken());
  const [refreshKey, setRefreshKey] = useState(0);

  useEffect(() => {
    if (!getToken()) return;
    api<Profile>("/me")
      .then(setProfile)
      .catch(() => setToken(null))
      .finally(() => setLoading(false));
  }, []);

  const refresh = useCallback(() => setRefreshKey((k) => k + 1), []);
  const logout = () => {
    setToken(null);
    setProfile(null);
  };

  if (loading) return <div className="min-h-screen bg-orange-50" />;
  if (!profile) return <Login onAuth={setProfile} />;

  return (
    <main className="h-screen bg-orange-50/60 p-3 md:p-5">
      <div className="mx-auto grid h-full max-w-6xl gap-4 md:grid-cols-[1fr_320px]">
        <Chat profile={profile} token={getToken()!} onToolActivity={refresh} />
        <div className="hidden overflow-y-auto md:block">
          <SidePanel profile={profile} refreshKey={refreshKey} onLogout={logout} />
        </div>
      </div>
    </main>
  );
}
