import { NavLink, Route, Routes } from "react-router-dom";
import { PipelinePage } from "./pages/PipelinePage";
import { SearchPage } from "./pages/SearchPage";
import { SearchProvider } from "./state/SearchContext";

export function App() {
  return (
    <div className="app">
      <header>
        <img src="/favicon.svg" alt="" width="22" height="22" />
        <strong>Career hunter</strong>
        <nav>
          <NavLink to="/" end>
            Search
          </NavLink>
          <NavLink to="/pipeline">History</NavLink>
        </nav>
      </header>
      {/* Above the routes, so search results and a running search survive a tab switch. */}
      <SearchProvider>
        <Routes>
          <Route path="/" element={<SearchPage />} />
          <Route path="/pipeline" element={<PipelinePage />} />
        </Routes>
      </SearchProvider>
    </div>
  );
}
