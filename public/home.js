const PAGE_SIZE = 25;
const SEARCH_RADIUS_KM = 10;
const UK_MAJOR_CITIES = Object.freeze([
  { name: 'London', latitude: 51.5072, longitude: -0.1276 },
  { name: 'Birmingham', latitude: 52.4862, longitude: -1.8904 },
  { name: 'Manchester', latitude: 53.4808, longitude: -2.2426 },
  { name: 'Liverpool', latitude: 53.4084, longitude: -2.9916 },
  { name: 'Leeds', latitude: 53.8008, longitude: -1.5491 },
  { name: 'Glasgow', latitude: 55.8642, longitude: -4.2518 },
  { name: 'Edinburgh', latitude: 55.9533, longitude: -3.1883 },
  { name: 'Bristol', latitude: 51.4545, longitude: -2.5879 },
  { name: 'Cardiff', latitude: 51.4816, longitude: -3.1791 },
  { name: 'Belfast', latitude: 54.5973, longitude: -5.9301 },
]);

const locationStatus = document.querySelector('#location-status');
const restaurantsHeading = document.querySelector('#restaurants-heading');
const restaurantList = document.querySelector('#restaurant-list');
const loadStatus = document.querySelector('#load-status');
const retryButton = document.querySelector('#retry-location');
const sentinel = document.querySelector('#scroll-sentinel');

const groups = {
  restaurants: { poi_type: 'restaurant' },
  hotels: { poi_types: 'hotel,hostel,guest_house,motel,resort,apartment,camp_site,chalet,bed_and_breakfast' },
  places: { poi_types: 'attraction,monument,museum,park,viewpoint,ruins,castle,zoo,theme_park' },
};
const tabs = [...document.querySelectorAll('[role="tab"]')];
const filters = document.querySelector('#filters');
const retrySearch = document.querySelector('#retry-search');
const state = {
  category: 'restaurants',
  cityName: '',
  generation: 0,
  locationGeneration: 0,
  query: {},

  latitude: null,
  longitude: null,
  offset: 0,
  loading: false,
  hasMore: true,
  started: false,
  fallbackCity: null,
};

function formatDistance(distanceKm) {
  const distance = Number(distanceKm);
  if (!Number.isFinite(distance)) return '';
  if (distance < 1) return `${Math.max(1, Math.round(distance * 1000))} m`;
  return `${distance.toFixed(distance < 10 ? 1 : 0)} km`;
}

function restaurantMeta(poi) {
  if (state.category === 'restaurants') return poi.osm_cuisine || '';
  const details = [poi.poi_type?.replaceAll('_', ' ')];
  if (state.category === 'hotels') {
    if (Number(poi.osm_stars) > 0) details.push(poi.osm_stars + ' stars');
    if (poi.osm_wheelchair === 'yes') details.push('Wheelchair accessible');
    if (poi.osm_internet_access === 'wlan') details.push('Wi-Fi');
  }
  return details.filter(Boolean).join(' · ');
}

function validImageUrl(value) {
  try {
    const url = new URL(value);
    return url.protocol === 'https:' ? url.href : '';
  } catch {
    return '';
  }
}

function restaurantBadges(poi) {
  const badges = [];
  if (state.category === 'restaurants' && poi.google_price_level) {
    const prices = {
      PRICE_LEVEL_INEXPENSIVE: '$',
      PRICE_LEVEL_MODERATE: '$$',
      PRICE_LEVEL_EXPENSIVE: '$$$',
      PRICE_LEVEL_VERY_EXPENSIVE: '$$$$',
    };
    badges.push(prices[poi.google_price_level] || 'Price listed');
  }
  const isOpen = poi.google_current_opening_hours?.openNow ?? poi.google_opening_hours?.openNow;
  if (isOpen === true) badges.push('Open now');
  if (isOpen === false) badges.push('Closed now');
  return badges;
}

function appendRating(link, poi) {
  const rating = Number(poi.google_rating);
  if (!Number.isFinite(rating) || rating <= 0) return;

  const ratingElement = document.createElement('span');
  ratingElement.className = 'restaurant-rating';
  ratingElement.setAttribute('aria-label', `Rated ${rating.toFixed(1)} out of 5`);
  const star = document.createElement('span');
  star.className = 'restaurant-rating-star';
  star.setAttribute('aria-hidden', 'true');
  star.textContent = '★';
  ratingElement.append(star, ` ${rating.toFixed(1)}`);
  if (poi.google_review_count) ratingElement.append(` (${poi.google_review_count})`);
  link.append(ratingElement);
}

function updateLabels() {
  const tab = document.getElementById(state.category);
  const name = tab.textContent;
  document.title = 'Nearby ' + name;
  document.querySelector('h1').textContent = 'Nearby ' + state.category;
  document.querySelector('#results').setAttribute('aria-labelledby', state.category);
  filters.hidden = state.category !== 'restaurants';
  const city = state.fallbackCity;
  restaurantsHeading.textContent = city ? name + ' in ' + city.name : name + ' near ' + (state.cityName || 'you');
  if (city) locationStatus.textContent = 'Showing ' + state.category + ' in ' + city.name + ' because your location is unavailable.';
  for (const option of tabs) {
    option.setAttribute('aria-selected', String(option === tab));
    option.tabIndex = option === tab ? 0 : -1;
  }
}

function restart() {
  state.generation++;
  state.offset = 0;
  state.hasMore = true;
  state.loading = false;
  retrySearch.hidden = true;
  restaurantList.replaceChildren();
  loadStatus.textContent = '';
  updateLabels();
  loadNextPage();
}

function selectCategory(tab) {
  if (tab.id === state.category) return;
  state.category = tab.id;
  const url = new URL(location.href);
  url.searchParams.set('category', tab.id);
  history.replaceState(null, '', url);
  restart();
}

tabs.forEach((tab, index) => {
  tab.addEventListener('click', () => selectCategory(tab));
  tab.addEventListener('keydown', event => {
    const target = { ArrowLeft: (index + 2) % 3, ArrowRight: (index + 1) % 3, Home: 0, End: 2 }[event.key];
    if (typeof target !== 'number') return;
    event.preventDefault();
    tabs[target].focus();
    selectCategory(tabs[target]);
  });
});

filters.addEventListener('submit', event => {
  event.preventDefault();
  state.query = {};
  for (const [name, value] of new FormData(filters)) {
    if (value.trim()) state.query[name] = value.trim();
  }
  restart();
});
retrySearch.addEventListener('click', loadNextPage);

async function loadAreaName() {
  const generation = state.locationGeneration;
  if (state.fallbackCity) return;
  const params = new URLSearchParams({
    latitude: String(state.latitude),
    longitude: String(state.longitude),
    limit: '1',
  });
  try {
    const response = await fetch(`/api/v1/search/cities?${params}`, { headers: { Accept: 'application/json' } });
    if (!response.ok) return;
    const payload = await response.json();
    const city = payload.results?.[0]?.name;
    if (city && generation === state.locationGeneration) {
      state.cityName = city;
      updateLabels();
    }
  } catch {
    // The restaurant search remains useful when the optional location label fails.
  }
}

function startRestaurantSearch(latitude, longitude, { city = null, status } = {}) {
  state.latitude = latitude;
  state.longitude = longitude;
  state.fallbackCity = city;
  state.started = true;
  locationStatus.textContent = status;
  restart();
  if (!city) loadAreaName();
}

function randomMajorUkCity() {
  return UK_MAJOR_CITIES[Math.floor(Math.random() * UK_MAJOR_CITIES.length)];
}

function startFallbackCitySearch() {
  const city = randomMajorUkCity();
  startRestaurantSearch(city.latitude, city.longitude, {
    city,

  });
}

function appendRestaurants(restaurants) {
  const fragment = document.createDocumentFragment();
  for (const poi of restaurants) {
    const article = document.createElement('article');
    article.className = 'restaurant';
    const link = document.createElement('a');
    link.className = 'restaurant-link';
    link.href = `/poi/${encodeURIComponent(poi.osm_id)}?category=${state.category}`;

    const imageUrl = validImageUrl(poi.photo_url || poi.primary_photo_url);
    if (imageUrl) {
      const photo = document.createElement('img');
      photo.className = 'restaurant-photo';
      photo.src = imageUrl;
      photo.alt = '';
      photo.loading = 'lazy';
      link.append(photo);
    } else {
      const fallback = document.createElement('div');
      fallback.className = 'restaurant-photo-fallback';
      fallback.setAttribute('aria-hidden', 'true');
      link.append(fallback);
    }

    const name = document.createElement('h3');
    name.className = 'restaurant-name';
    name.textContent = poi.name || 'Unnamed place';
    link.append(name);
    appendRating(link, poi);

    const distance = formatDistance(poi.distance_km);
    if (distance) {
      const distanceElement = document.createElement('span');
      distanceElement.className = 'restaurant-distance';
      distanceElement.textContent = distance;
      link.append(distanceElement);
    }

    const meta = restaurantMeta(poi);
    if (meta) {
      const metaElement = document.createElement('p');
      metaElement.className = 'restaurant-meta';
      metaElement.textContent = meta;
      link.append(metaElement);
    }
    const badges = restaurantBadges(poi);
    if (badges.length > 0) {
      const badgesElement = document.createElement('div');
      badgesElement.className = 'restaurant-badges';
      for (const badge of badges) {
        const badgeElement = document.createElement('span');
        badgeElement.className = `restaurant-badge${badge === 'Open now' ? ' is-open' : badge === 'Closed now' ? ' is-closed' : ''}`;
        badgeElement.textContent = badge;
        badgesElement.append(badgeElement);
      }
      link.append(badgesElement);
    }
    article.append(link);
    fragment.append(article);
  }
  restaurantList.append(fragment);
}

function showEmptyState(message) {
  restaurantList.replaceChildren();
  const empty = document.createElement('p');
  empty.className = 'empty-state';
  empty.textContent = message;
  restaurantList.append(empty);
}

async function loadNextPage() {
  if (!state.started || state.loading || !state.hasMore) return;
  state.loading = true;
  const generation = state.generation;
  retrySearch.hidden = true;
  loadStatus.textContent = (state.offset ? 'Loading more ' : 'Loading ') + state.category + '…';

  const params = new URLSearchParams({
    latitude: String(state.latitude),
    longitude: String(state.longitude),
    ...groups[state.category],
    ...(state.category === 'restaurants' ? state.query : {}),
    radius_km: String(SEARCH_RADIUS_KM),
    limit: String(PAGE_SIZE),
    offset: String(state.offset),
  });

  try {
    const response = await fetch(`/api/v1/search/pois?${params}`, { headers: { Accept: 'application/json' } });
    if (!response.ok) throw new Error(`Search failed with ${response.status}`);
    const payload = await response.json();
    if (generation !== state.generation) return;
    const restaurants = Array.isArray(payload.results) ? payload.results : [];

    if (state.offset === 0 && restaurants.length === 0) {
      const { q, cuisine } = state.query;
      const filter = q && cuisine ? 'name and cuisine' : q ? 'name' : cuisine ? 'cuisine' : '';
      showEmptyState('No ' + state.category + ' within 10 km' +
        (state.category === 'restaurants' && filter ? ' match your ' + filter : '') + '.');
    } else {
      appendRestaurants(restaurants);
    }

    state.offset += restaurants.length;
    state.hasMore = restaurants.length === PAGE_SIZE;
    loadStatus.textContent = state.hasMore ? '' : (restaurants.length ? 'You have reached the end of nearby ' + state.category + '.' : '');
  } catch (_error) {
    if (generation !== state.generation) return;
    retrySearch.hidden = false;
    loadStatus.textContent = 'Could not load nearby ' + state.category + '.';
  } finally {
    if (generation === state.generation) state.loading = false;
  }
}

function handleLocationError() {
  retryButton.hidden = false;
  startFallbackCitySearch();
}

function requestLocation() {
  state.locationGeneration++;
  state.started = false;
  state.cityName = '';
  state.fallbackCity = null;
  restart();
  if (!navigator.geolocation) {
    handleLocationError();
    return;
  }

  locationStatus.textContent = 'Finding your location...';
  retryButton.hidden = true;
  loadStatus.textContent = '';


  navigator.geolocation.getCurrentPosition(position => {
    startRestaurantSearch(position.coords.latitude, position.coords.longitude, {
      status: 'Location found.',
    });
  }, handleLocationError, {
    enableHighAccuracy: false,
    timeout: 10000,
    maximumAge: 300000,
  });
}

const observer = new IntersectionObserver(entries => {
  if (entries.some(entry => entry.isIntersecting)) loadNextPage();
}, { rootMargin: '240px 0px' });

const initial = new URL(location.href).searchParams.get('category');
if (Object.hasOwn(groups, initial)) state.category = initial;
observer.observe(sentinel);
retryButton.addEventListener('click', requestLocation);
requestLocation();
