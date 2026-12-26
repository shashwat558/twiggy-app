import { useEffect, useState } from "react";

type Restaurant = { id: string; name: string; city: string; cuisine: string };

export default function App() {
  const [restaurant, setRestaurant] = useState<Restaurant | null>(null);

  useEffect(() => {
    fetch("/api/restaurants/R001")
      .then((r) => r.json())
      .then(setRestaurant);
  }, []);

  return (
    <main className="min-h-screen bg-orange-50 flex items-center justify-center">
      <div className="text-center">
        <h1 className="text-4xl font-bold text-orange-600">Genie</h1>
        <p className="mt-2 text-gray-600">
          {restaurant ? `${restaurant.name} · ${restaurant.cuisine} · ${restaurant.city}` : "Loading..."}
        </p>
      </div>
    </main>
  );
}
