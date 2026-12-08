import { useEffect, useRef, useState } from 'react';
import { api } from './api.js';
import { useSearch } from './useSearch.js';

const MEDIA = { movie: 'Movie', tv: 'TV series' };
const TMDB_LOGO = '/tmdb-logo.svg';

function Icon({ name, ...props }) {
  const paths = {
    search: (
      <>
        <circle cx="10.5" cy="10.5" r="6.5" />
        <path d="m16 16 4.5 4.5" />
      </>
    ),
    bookmark: <path d="M6 3h12v19l-6-4-6 4z" />,
    arrow: <path d="M4 12h16m-6-6 6 6-6 6" />,
    check: <path d="m5 12 4 4L19 6" />,
    film: (
      <>
        <rect x="3" y="4" width="18" height="16" rx="2" />
        <path d="M7 4v16M17 4v16M3 9h4m-4 6h4m10-6h4m-4 6h4" />
      </>
    ),
  };
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.6"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      {...props}
    >
      {paths[name]}
    </svg>
  );
}

function Poster({ story }) {
  const [failed, setFailed] = useState(false);
  useEffect(() => setFailed(false), [story.poster_url]);
  return story.poster_url && !failed ? (
    <img
      className="poster"
      src={story.poster_url}
      alt={`${story.title} poster`}
      loading="lazy"
      onError={() => setFailed(true)}
    />
  ) : (
    <div className="poster poster-fallback" aria-label="Poster unavailable">
      <Icon name="film" />
      <span>No poster</span>
    </div>
  );
}

export function progressLabel(progress) {
  if (progress.status === 'not_started') return 'Not started yet';
  if (progress.status === 'completed') return 'Completed';
  if (progress.minutes != null) return `${progress.minutes} minutes watched`;
  return `${progress.season === 0 ? 'Specials' : `Season ${progress.season}`} · Episode ${progress.last_completed_episode} completed`;
}

function ProgressEditor({ story, existing, onSaved, onClose }) {
  const [details, setDetails] = useState(null);
  const [detailError, setDetailError] = useState('');
  const [detailRetry, setDetailRetry] = useState(0);
  const [status, setStatus] = useState(existing?.status || 'not_started');
  const [season, setSeason] = useState(existing?.season ?? '');
  const [episode, setEpisode] = useState(existing?.last_completed_episode ?? '');
  const [minutes, setMinutes] = useState(existing?.minutes ?? '');
  const [episodes, setEpisodes] = useState([]);
  const [episodeState, setEpisodeState] = useState('idle');
  const [episodeError, setEpisodeError] = useState('');
  const [episodeRetry, setEpisodeRetry] = useState(0);
  const [saveError, setSaveError] = useState('');
  const [saving, setSaving] = useState(false);
  const heading = useRef(null);
  const mounted = useRef(false);
  const saveLock = useRef(false);
  useEffect(() => {
    mounted.current = true;
    heading.current?.focus();
    return () => {
      mounted.current = false;
    };
  }, []);
  useEffect(() => {
    const controller = new AbortController();
    let active = true;
    setDetails(null);
    setDetailError('');
    api(`/stories/${story.media_type}/${story.source_id}`, { signal: controller.signal })
      .then((data) => {
        if (active) setDetails(data);
      })
      .catch((error) => {
        if (active && error.name !== 'AbortError') setDetailError(error.message);
      });
    return () => {
      active = false;
      controller.abort();
    };
  }, [story.media_type, story.source_id, detailRetry]);
  useEffect(() => {
    const controller = new AbortController();
    let active = true;
    setEpisodes([]);
    setEpisodeError('');
    if (story.media_type !== 'tv' || status !== 'in_progress' || season === '') {
      setEpisodeState('idle');
      return () => {
        active = false;
        controller.abort();
      };
    }
    setEpisodeState('loading');
    api(`/stories/tv/${story.source_id}/seasons/${season}`, { signal: controller.signal })
      .then((data) => {
        if (active) {
          setEpisodes(data.episodes);
          setEpisodeState('ready');
        }
      })
      .catch((error) => {
        if (active && error.name !== 'AbortError') {
          setEpisodeError(error.message);
          setEpisodeState('error');
        }
      });
    return () => {
      active = false;
      controller.abort();
    };
  }, [story.media_type, story.source_id, season, status, episodeRetry]);

  const tvValid =
    details?.seasons.some((s) => s.season_number === Number(season)) &&
    season !== '' &&
    episodeState === 'ready' &&
    episodes.includes(Number(episode));
  const movieValid =
    Number.isInteger(Number(minutes)) &&
    Number(minutes) > 0 &&
    Number(minutes) <= 10000 &&
    (!details?.runtime || Number(minutes) < details.runtime);
  const valid =
    details && (status !== 'in_progress' || (story.media_type === 'tv' ? tvValid : movieValid));

  async function save(event) {
    event.preventDefault();
    if (!valid || saveLock.current) return;
    saveLock.current = true;
    setSaving(true);
    setSaveError('');
    const progress = { status };
    if (status === 'in_progress') {
      if (story.media_type === 'tv')
        Object.assign(progress, {
          season: Number(season),
          last_completed_episode: Number(episode),
        });
      else progress.minutes = Number(minutes);
    }
    try {
      const saved = await api('/library', {
        method: 'POST',
        body: JSON.stringify({
          media_type: story.media_type,
          source_id: story.source_id,
          progress,
        }),
      });
      // The parent records a completed save even if the user selected another title.
      onSaved(saved);
    } catch (error) {
      if (mounted.current) setSaveError(error.message);
    } finally {
      saveLock.current = false;
      if (mounted.current) setSaving(false);
    }
  }

  return (
    <section className="selection-panel" aria-labelledby="selection-title">
      <div className="panel-top">
        <span className="eyebrow">02 / YOUR PLACE</span>
        <button className="text-button" onClick={onClose} aria-label="Close selection">
          Close ×
        </button>
      </div>
      <div className="selected-story">
        <Poster story={story} />
        <div>
          <p className="metadata">
            {MEDIA[story.media_type]} · {story.release_year || 'Year unavailable'}
          </p>
          <h2 id="selection-title" ref={heading} tabIndex="-1">
            {story.title}
          </h2>
          {details?.runtime && <p className="metadata">{details.runtime} minutes</p>}
        </div>
      </div>
      <div className="panel-divider" />
      <h3>Where did you leave off?</h3>
      <p className="muted">Keep a bookmark for your next visit.</p>
      {!details && !detailError && <p role="status">Loading title details…</p>}
      {detailError && (
        <div className="error" role="alert">
          {detailError}
          <button className="text-button" onClick={() => setDetailRetry((v) => v + 1)}>
            Try again
          </button>
        </div>
      )}
      {details && (
        <form onSubmit={save}>
          <fieldset disabled={saving}>
            <legend className="sr-only">Viewing progress</legend>
            <label htmlFor="viewing-status">Your progress</label>
            <select
              id="viewing-status"
              value={status}
              onChange={(e) => {
                setStatus(e.target.value);
                setSaveError('');
              }}
            >
              <option value="not_started">Not started yet</option>
              <option value="in_progress">
                {story.media_type === 'tv' ? 'I have completed episodes' : 'Currently watching'}
              </option>
              {story.media_type === 'movie' && <option value="completed">Completed</option>}
            </select>
            {status === 'in_progress' && story.media_type === 'tv' && (
              <div className="progress-fields">
                <div>
                  <label htmlFor="season">Season</label>
                  <select
                    id="season"
                    value={season}
                    onChange={(e) => {
                      setSeason(e.target.value);
                      setEpisode('');
                      setSaveError('');
                    }}
                  >
                    <option value="">Choose a season</option>
                    {details.seasons.map((s) => (
                      <option key={s.season_number} value={s.season_number}>
                        {s.season_number === 0 ? 'Specials' : `Season ${s.season_number}`}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label htmlFor="episode">Last completed episode</label>
                  <select
                    id="episode"
                    value={episode}
                    disabled={episodeState !== 'ready'}
                    onChange={(e) => {
                      setEpisode(e.target.value);
                      setSaveError('');
                    }}
                  >
                    <option value="">
                      {episodeState === 'loading' ? 'Loading episodes…' : 'Choose an episode'}
                    </option>
                    {episodes.map((n) => (
                      <option key={n} value={n}>
                        Episode {n}
                      </option>
                    ))}
                  </select>
                </div>
                {episodeState === 'ready' && episodes.length === 0 && (
                  <p className="muted">TMDB has no episodes for this season yet.</p>
                )}
                {details.seasons.length === 0 && (
                  <p className="muted">
                    TMDB has no seasons for this title yet. You can save it as not started.
                  </p>
                )}
                {episodeError && (
                  <p className="error" role="alert">
                    {episodeError}{' '}
                    <button
                      type="button"
                      className="text-button"
                      onClick={() => setEpisodeRetry((v) => v + 1)}
                    >
                      Retry episodes
                    </button>
                  </p>
                )}
              </div>
            )}
            {status === 'in_progress' && story.media_type === 'movie' && (
              <div className="movie-progress">
                <label htmlFor="minutes">Minutes watched</label>
                <input
                  id="minutes"
                  type="number"
                  min="1"
                  max={details.runtime ? details.runtime - 1 : 10000}
                  step="1"
                  value={minutes}
                  onChange={(e) => {
                    setMinutes(e.target.value);
                    setSaveError('');
                  }}
                  placeholder="e.g. 45"
                  required
                />
                <p className="muted">
                  {details.runtime
                    ? `Of ${details.runtime} minutes. Finished? Choose Completed above.`
                    : 'Runtime is unavailable. Enter your current position in minutes.'}
                </p>
              </div>
            )}
            <p className="privacy-note">
              <Icon name="bookmark" />
              Only your viewing position is saved. Story summaries come later.
            </p>
            <button className="primary-button" disabled={!valid || saving} type="submit">
              {saving ? 'Saving…' : 'Save my place'}
              <Icon name="arrow" />
            </button>
          </fieldset>
          {saveError && (
            <p className="error" role="alert">
              {saveError}
            </p>
          )}
        </form>
      )}
    </section>
  );
}

export default function App() {
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState('all');
  const [retry, setRetry] = useState(0);
  const search = useSearch(query, filter, retry);
  const [selected, setSelected] = useState(null);
  const [library, setLibrary] = useState([]);
  const [libraryState, setLibraryState] = useState('loading');
  const [libraryRetry, setLibraryRetry] = useState(0);
  const [health, setHealth] = useState(null);
  const [healthError, setHealthError] = useState('');
  const [notice, setNotice] = useState('');
  const searchInput = useRef(null);

  useEffect(() => {
    let active = true;
    const controller = new AbortController();
    setHealthError('');
    api('/health', { signal: controller.signal })
      .then((data) => {
        if (active) setHealth(data);
      })
      .catch((error) => {
        if (active) setHealthError(error.message);
      });
    setLibraryState('loading');
    api('/library', { signal: controller.signal })
      .then((data) => {
        if (active) {
          setLibrary(data.items);
          setLibraryState('ready');
        }
      })
      .catch(() => {
        if (active) setLibraryState('error');
      });
    return () => {
      active = false;
      controller.abort();
    };
  }, [libraryRetry]);

  function choose(story) {
    setSelected(story);
    setNotice('');
  }
  function saved(story) {
    setLibrary((items) => [story, ...items.filter((item) => item.story_id !== story.story_id)]);
    setNotice(`Saved ${story.title} — ${progressLabel(story.progress)}.`);
  }

  return (
    <div className="app-shell">
      <header className="site-header">
        <a href="#" className="brand" aria-label="StoryBored home">
          <span className="brand-mark">
            <Icon name="bookmark" />
          </span>
          StoryBored<span className="brand-dot">.</span>
        </a>
        <a className="library-link" href="#your-stories">
          Your stories <span>{library.length.toString().padStart(2, '0')}</span>
        </a>
      </header>
      <main>
        <section className="intro">
          <div className="eyebrow">
            <span className="little-line" /> EVERY STORY STARTS SOMEWHERE
          </div>
          <h1>
            Find your story.
            <br />
            <em>Keep your place.</em>
          </h1>
          <p>
            A movie you can’t stop thinking about. A series you’re halfway through.
            <br className="desktop-break" /> Start here, and pick up right where you left off.
          </p>
        </section>
        {(health?.tmdb_configured === false || healthError) && (
          <aside className="setup-notice" role="status">
            <span className="notice-dot" />
            <div>
              <strong>
                {healthError ? 'The local server is unavailable' : 'One small setup step'}
              </strong>
              <p>
                {healthError || (
                  <>
                    To search the catalogue, add your TMDB API Read Access Token to{' '}
                    <code>TMDB_READ_ACCESS_TOKEN</code> in the project’s <code>.env</code>, then
                    restart the backend. Your saved stories stay available.
                  </>
                )}
              </p>
            </div>
            <button className="text-button" onClick={() => setLibraryRetry((v) => v + 1)}>
              Check again
            </button>
          </aside>
        )}
        <div className="workspace">
          <section className="discovery" aria-labelledby="find-title">
            <div className="section-heading">
              <span className="eyebrow">01 / DISCOVER</span>
              <span className="small-label">Movies & television</span>
            </div>
            <h2 id="find-title" className="sr-only">
              Find a story
            </h2>
            <div className="search-box">
              <Icon name="search" />
              <input
                ref={searchInput}
                aria-label="Search movies and TV series"
                type="search"
                value={query}
                maxLength={200}
                placeholder="Search for a movie or TV series…"
                autoComplete="off"
                onChange={(e) => setQuery(e.target.value)}
                aria-describedby="search-help"
              />
              <kbd>⌕</kbd>
            </div>
            <div className="filter-row">
              <div className="filters" role="group" aria-label="Media type">
                {[
                  ['all', 'All stories'],
                  ['movie', 'Movies'],
                  ['tv', 'TV series'],
                ].map(([value, label]) => (
                  <button
                    key={value}
                    aria-pressed={filter === value}
                    className={filter === value ? 'active' : ''}
                    onClick={() => setFilter(value)}
                  >
                    {label}
                  </button>
                ))}
              </div>
              <span id="search-help" className="search-help">
                Powered by TMDB
              </span>
            </div>
            <div className="search-content" aria-busy={search.status === 'loading'}>
              {search.status === 'idle' && (
                <div className="empty-search">
                  <div className="bookmark-art" aria-hidden="true">
                    <span />
                    <span />
                    <span />
                    <Icon name="bookmark" />
                  </div>
                  <h3>So, what are you watching?</h3>
                  <p>
                    Search a title to find the right movie or series.
                    <br />
                    We’ll help you bookmark your place.
                  </p>
                  <p className="search-hint">Start with at least two characters.</p>
                </div>
              )}
              {search.status === 'loading' && (
                <div className="loading-state" role="status">
                  <span className="spinner" />
                  Finding your story…
                </div>
              )}
              {search.status === 'error' && (
                <div className="result-message" role="alert">
                  <h3>Search is taking a break</h3>
                  <p>{search.error}</p>
                  <button className="secondary-button" onClick={() => setRetry((v) => v + 1)}>
                    Try again
                  </button>
                </div>
              )}
              {search.status === 'ready' && search.results.length === 0 && (
                <div className="result-message" role="status">
                  <h3>No stories found</h3>
                  <p>Try a longer title, a different spelling, or another filter.</p>
                </div>
              )}
              {search.status === 'ready' && search.results.length > 0 && (
                <>
                  <div className="results-heading">
                    <h3>Suggested stories</h3>
                    <span>{search.results.length} found</span>
                  </div>
                  <ul className="results-list">
                    {search.results.map((story) => (
                      <li key={story.story_id}>
                        <button
                          className={`result-card ${selected?.story_id === story.story_id ? 'selected' : ''}`}
                          aria-pressed={selected?.story_id === story.story_id}
                          onClick={() => choose(story)}
                        >
                          <Poster story={story} />
                          <span className="result-text">
                            <strong>{story.title}</strong>
                            <span>
                              {story.release_year || 'Year unavailable'}
                              <span className="meta-dot">·</span>
                              {MEDIA[story.media_type]}
                            </span>
                          </span>
                          <Icon name={selected?.story_id === story.story_id ? 'check' : 'arrow'} />
                        </button>
                      </li>
                    ))}
                  </ul>
                  <p className="catalogue-note">
                    Showing the first page of matches in TMDB’s order. Refine your title for more
                    precise results.
                  </p>
                </>
              )}
            </div>
          </section>
          <aside className="right-column">
            {selected ? (
              <ProgressEditor
                key={selected.story_id}
                story={selected}
                existing={library.find((item) => item.story_id === selected.story_id)?.progress}
                onSaved={saved}
                onClose={() => {
                  setSelected(null);
                  searchInput.current?.focus();
                }}
              />
            ) : (
              <section className="placeholder-panel">
                <span className="eyebrow">02 / YOUR PLACE</span>
                <div className="line-illustration" aria-hidden="true">
                  <Icon name="bookmark" />
                  <span>TO BE CONTINUED</span>
                </div>
                <h2>
                  A little bookmark.
                  <br />A better next chapter.
                </h2>
                <p>
                  Choose a story to save your viewing progress. Your place will be here when you
                  return.
                </p>
                <div className="panel-divider" />
                <span className="local-note">
                  <span className="notice-dot" />
                  Saved on this computer
                </span>
              </section>
            )}
            {notice && (
              <div className="save-notice" role="status">
                <Icon name="check" />
                <span>{notice}</span>
              </div>
            )}
          </aside>
        </div>
        <section className="library-section" id="your-stories" aria-labelledby="library-title">
          <div className="library-heading">
            <div>
              <span className="eyebrow">YOUR PERSONAL SHELF</span>
              <h2 id="library-title">
                Stories in progress<span className="count">{library.length}</span>
              </h2>
            </div>
            <span className="small-label">A place for every unfinished story.</span>
          </div>
          {libraryState === 'loading' && (
            <p className="muted" role="status">
              Loading your saved stories…
            </p>
          )}
          {libraryState === 'error' && (
            <p className="error" role="alert">
              Couldn’t load saved stories.{' '}
              <button className="text-button" onClick={() => setLibraryRetry((v) => v + 1)}>
                Try again
              </button>
            </p>
          )}
          {libraryState === 'ready' && library.length === 0 && (
            <div className="empty-library">
              <Icon name="bookmark" />
              <p>
                Your shelf is a blank page.
                <span>Choose a story above and save your place to make it yours.</span>
              </p>
            </div>
          )}
          {library.length > 0 && (
            <ul className="shelf">
              {library.map((story) => (
                <li key={story.story_id}>
                  <button className="shelf-card" onClick={() => choose(story)}>
                    <Poster story={story} />
                    <span>
                      <strong>{story.title}</strong>
                      <span className="metadata">
                        {story.release_year || 'Year unavailable'} · {MEDIA[story.media_type]}
                      </span>
                      <span className="saved-progress">{progressLabel(story.progress)}</span>
                    </span>
                    <Icon name="arrow" />
                  </button>
                </li>
              ))}
            </ul>
          )}
        </section>
      </main>
      <footer className="site-footer">
        <div>
          <span className="footer-brand">StoryBored.</span>
          <span>Your place in the story.</span>
        </div>
        <section className="credits" aria-label="Credits">
          <a href="https://www.themoviedb.org" target="_blank" rel="noreferrer">
            <img src={TMDB_LOGO} alt="The Movie Database (TMDB)" width="55" height="40" />
          </a>
          <p>
            <strong>Catalogue & images by TMDB</strong>
            <br />
            This product uses the TMDB API but is not endorsed or certified by TMDB.
          </p>
        </section>
      </footer>
    </div>
  );
}
