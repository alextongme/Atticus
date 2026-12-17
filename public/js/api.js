/* ============================
   Atticus — API Client
   ============================ */

function nearQuery(sep, near) {
  if (!near) return '';
  return sep + 'near=' + near.lat + ',' + near.lng + '&within=' + near.within + '&limit=' + near.limit;
}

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
  // near (optional): { lat, lng, within, limit } for the listings nearest a
  // point, nearest first, found by the server.
  getListings(near)       { return this.request('/api/listings' + nearQuery('?', near)); },
  getListing(id)          { return this.request('/api/listings/' + id); },
  searchListings(q, near) { return this.request('/api/listings/search?q=' + encodeURIComponent(q) + nearQuery('&', near)); },
  createListing(formData) {
    return fetch('/api/listings', { method: 'POST', body: formData })
      .then(async res => {
        const data = await res.json().catch(() => null);
        if (!res.ok) throw new Error((data && data.error) || res.statusText);
        return data;
      });
  },
  updateListing(id, data) { return this.request('/api/listings/' + id, { method: 'PUT', body: JSON.stringify(data) }); },
  setListingStatus(id, status) { return this.request('/api/listings/' + id + '/status', { method: 'PUT', body: JSON.stringify({ status: status }) }); },
  deleteListing(id)       { return this.request('/api/listings/' + id, { method: 'DELETE' }); },

  // Profile & Favorites
  getProfile()            { return this.request('/api/profile'); },
  addFavorite(id)         { return this.request('/api/favorites/' + id, { method: 'POST' }); },
  removeFavorite(id)      { return this.request('/api/favorites/' + id, { method: 'DELETE' }); },

  // Messages
  getConversations()      { return this.request('/api/conversations'); },
  unreadCount()           { return this.request('/api/conversations/unread'); },
  getConversation(id)     { return this.request('/api/conversations/' + id); },
  messageSeller(listingId, body) { return this.request('/api/listings/' + listingId + '/messages', { method: 'POST', body: JSON.stringify({ body }) }); },
  sendMessage(id, body)   { return this.request('/api/conversations/' + id + '/messages', { method: 'POST', body: JSON.stringify({ body }) }); },
  makeOffer(id, amount)   { return this.request('/api/conversations/' + id + '/offers', { method: 'POST', body: JSON.stringify({ amount }) }); },
  answerOffer(id, offerId, accept) { return this.request('/api/conversations/' + id + '/offers/' + offerId + (accept ? '/accept' : '/decline'), { method: 'POST' }); },
  choosePayment(id, method) { return this.request('/api/conversations/' + id + '/payment', { method: 'POST', body: JSON.stringify({ method }) }); },
};
