/* ============================
   Atticus — API Client
   ============================ */

const API = {
  async request(url, options = {}) {
    const config = { headers: {}, ...options };
    if (config.body && typeof config.body === 'string') {
      config.headers['Content-Type'] = 'application/json';
    }
    const res = await fetch(url, config);
    if (res.status === 204) return null;
    const data = await res.json().catch(() => null);
    if (!res.ok) {
      throw new Error((data && (data.error || data.message)) || res.statusText);
    }
    return data;
  },

  // Auth
  me()                    { return this.request('/api/me'); },
  login(username, password) { return this.request('/api/auth/login', { method: 'POST', body: JSON.stringify({ username, password }) }); },
  signup(data)            { return this.request('/api/auth/signup', { method: 'POST', body: JSON.stringify(data) }); },
  demo()                  { return this.request('/api/auth/demo', { method: 'POST' }); },
  logout()                { return this.request('/api/auth/logout', { method: 'POST' }); },

  // Listings
  // One page of what is for sale: { listings, total, page, pageSize }.
  // params: q, category, condition, min, max, sort (nearest, newest,
  // price-asc, price-desc), page, featured (1: only featured listings), and
  // near: { lat, lng, within (meters) }.
  searchListings(params) {
    const sp = new URLSearchParams();
    for (const name of ['q', 'category', 'condition', 'min', 'max', 'sort', 'page', 'featured']) {
      const value = params[name];
      if (value !== undefined && value !== null && value !== '') sp.set(name, value);
    }
    if (params.near) {
      sp.set('near', params.near.lat + ',' + params.near.lng);
      if (params.near.within) sp.set('within', params.near.within);
    }
    return this.request('/api/listings/search?' + sp);
  },
  getListing(id)          { return this.request('/api/listings/' + id); },
  createListing(formData) { return this.sendForm('POST', '/api/listings', formData); },
  // The photos a listing keeps, in order, and any new ones (see routes/api.js).
  updatePhotos(id, formData) { return this.sendForm('PUT', '/api/listings/' + id + '/photos', formData); },
  sendForm(method, url, formData) {
    return fetch(url, { method, body: formData })
      .then(async res => {
        const data = await res.json().catch(() => null);
        if (!res.ok) throw new Error((data && data.error) || res.statusText);
        return data;
      });
  },
  getSimilar(id)          { return this.request('/api/listings/' + id + '/similar'); },
  reportListing(id, reason, note) { return this.request('/api/listings/' + id + '/report', { method: 'POST', body: JSON.stringify({ reason, note }) }); },
  updateListing(id, data) { return this.request('/api/listings/' + id, { method: 'PUT', body: JSON.stringify(data) }); },
  setListingStatus(id, status) { return this.request('/api/listings/' + id + '/status', { method: 'PUT', body: JSON.stringify({ status: status }) }); },
  deleteListing(id)       { return this.request('/api/listings/' + id, { method: 'DELETE' }); },
  // Feature a listing of yours for 1, 7 or 30 days (a demo: nothing is charged).
  featureListing(id, days) { return this.request('/api/listings/' + id + '/feature', { method: 'POST', body: JSON.stringify({ days: days }) }); },

  // A person's public page
  getUser(username)       { return this.request('/api/users/' + encodeURIComponent(username)); },

  // Profile & Favorites
  getProfile()            { return this.request('/api/profile'); },
  addFavorite(id)         { return this.request('/api/favorites/' + id, { method: 'POST' }); },
  removeFavorite(id)      { return this.request('/api/favorites/' + id, { method: 'DELETE' }); },

  // Messages
  getConversations()      { return this.request('/api/conversations'); },
  unreadCount()           { return this.request('/api/conversations/unread'); },
  getConversation(id)     { return this.request('/api/conversations/' + id); },
  offerOnListing(listingId, amount) { return this.request('/api/listings/' + listingId + '/offers', { method: 'POST', body: JSON.stringify({ amount }) }); },
  messageSeller(listingId, body) { return this.request('/api/listings/' + listingId + '/messages', { method: 'POST', body: JSON.stringify({ body }) }); },
  sendMessage(id, body)   { return this.request('/api/conversations/' + id + '/messages', { method: 'POST', body: JSON.stringify({ body }) }); },
  makeOffer(id, amount)   { return this.request('/api/conversations/' + id + '/offers', { method: 'POST', body: JSON.stringify({ amount }) }); },
  answerOffer(id, offerId, accept) { return this.request('/api/conversations/' + id + '/offers/' + offerId + (accept ? '/accept' : '/decline'), { method: 'POST' }); },
  choosePayment(id, method) { return this.request('/api/conversations/' + id + '/payment', { method: 'POST', body: JSON.stringify({ method }) }); },
  proposePickup(id, plan) { return this.request('/api/conversations/' + id + '/pickup', { method: 'POST', body: JSON.stringify(plan) }); },
  confirmPickup(id)       { return this.request('/api/conversations/' + id + '/pickup/confirm', { method: 'POST' }); },
  rate(id, rating, note)  { return this.request('/api/conversations/' + id + '/review', { method: 'POST', body: JSON.stringify({ rating, note }) }); },
};
