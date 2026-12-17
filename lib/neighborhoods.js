// New York neighbourhoods and a rough centre point for each, so a listing can
// say "Chelsea" without an outside service or an API key. A listing takes the
// name of the nearest centre. The points are approximate (a few hundred
// meters either way is fine for a label). Past MAX_METERS from every centre,
// a listing is somewhere this table does not cover and gets no name.
const { distanceMeters } = require('./geo');

const MAX_METERS = 3000;

// [name, latitude, longitude]
const NEIGHBORHOODS = [
  // Manhattan
  ['Financial District', 40.7075, -74.0113],
  ['Battery Park City', 40.7116, -74.0158],
  ['Tribeca', 40.7163, -74.0086],
  ['Chinatown', 40.7158, -73.997],
  ['Lower East Side', 40.715, -73.9843],
  ['SoHo', 40.7233, -74.003],
  ['East Village', 40.7265, -73.9815],
  ['Greenwich Village', 40.7310, -73.997],
  ['West Village', 40.7358, -74.005],
  ['Chelsea', 40.7465, -74.0014],
  ['Flatiron', 40.7411, -73.9897],
  ['Gramercy', 40.7368, -73.9845],
  ['Murray Hill', 40.7479, -73.9757],
  ['Midtown', 40.7549, -73.984],
  ["Hell's Kitchen", 40.7638, -73.9918],
  ['Upper West Side', 40.787, -73.9754],
  ['Upper East Side', 40.7736, -73.9566],
  ['Morningside Heights', 40.809, -73.962],
  ['Harlem', 40.8116, -73.9465],
  ['East Harlem', 40.7957, -73.9389],
  ['Washington Heights', 40.8417, -73.9394],
  ['Inwood', 40.8677, -73.9212],
  // Brooklyn
  ['Greenpoint', 40.7305, -73.9515],
  ['Williamsburg', 40.7081, -73.9571],
  ['Bushwick', 40.6944, -73.9213],
  ['DUMBO', 40.7033, -73.9881],
  ['Brooklyn Heights', 40.696, -73.9933],
  ['Fort Greene', 40.6889, -73.9748],
  ['Clinton Hill', 40.6895, -73.9661],
  ['Bedford-Stuyvesant', 40.6872, -73.9418],
  ['Cobble Hill', 40.686, -73.9962],
  ['Carroll Gardens', 40.6795, -73.9991],
  ['Red Hook', 40.6734, -74.0083],
  ['Gowanus', 40.6733, -73.99],
  ['Park Slope', 40.671, -73.9814],
  ['Prospect Heights', 40.6775, -73.9692],
  ['Crown Heights', 40.6694, -73.9422],
  ['Prospect Lefferts Gardens', 40.6592, -73.9505],
  ['Windsor Terrace', 40.6539, -73.9758],
  ['Sunset Park', 40.6455, -74.0124],
  ['Kensington', 40.6377, -73.9721],
  ['Flatbush', 40.6409, -73.9624],
  ['Borough Park', 40.6339, -73.9968],
  ['Bay Ridge', 40.6264, -74.0299],
  ['Midwood', 40.6204, -73.96],
  ['Bensonhurst', 40.6015, -73.9937],
  ['Sheepshead Bay', 40.5872, -73.954],
  ['Brighton Beach', 40.5776, -73.9614],
  ['Coney Island', 40.5755, -73.9707],
  ['Brownsville', 40.6629, -73.9093],
  ['East New York', 40.659, -73.8759],
  ['Canarsie', 40.6402, -73.906],
  // Queens
  ['Long Island City', 40.7447, -73.9485],
  ['Astoria', 40.7644, -73.9235],
  ['Sunnyside', 40.7433, -73.9196],
  ['Woodside', 40.7454, -73.903],
  ['Maspeth', 40.723, -73.9067],
  ['Ridgewood', 40.7004, -73.9057],
  ['Jackson Heights', 40.7557, -73.8831],
  ['Elmhurst', 40.7362, -73.878],
  ['Corona', 40.745, -73.8642],
  ['Rego Park', 40.7264, -73.8616],
  ['Forest Hills', 40.7181, -73.8448],
  ['Kew Gardens', 40.7099, -73.8307],
  ['Richmond Hill', 40.6958, -73.8272],
  ['Howard Beach', 40.6571, -73.843],
  ['Flushing', 40.7675, -73.8331],
  ['Fresh Meadows', 40.7335, -73.7801],
  ['Jamaica', 40.7027, -73.789],
  ['Bayside', 40.7686, -73.7771],
  // The Bronx
  ['Mott Haven', 40.8091, -73.9229],
  ['Concourse', 40.834, -73.918],
  ['Fordham', 40.8615, -73.89],
  ['Kingsbridge', 40.878, -73.905],
  ['Riverdale', 40.89, -73.912],
  ['Parkchester', 40.837, -73.86],
  ['Morris Park', 40.852, -73.86],
  ['Pelham Bay', 40.8506, -73.833],
  ['Throgs Neck', 40.819, -73.819],
  // Staten Island
  ['St. George', 40.6437, -74.0773],
  ['Stapleton', 40.627, -74.077],
  ['New Dorp', 40.573, -74.117],
  ['Tottenville', 40.51, -74.244],
];

// The name of the neighbourhood nearest a point, or null when the point is
// missing or outside the table.
function neighborhoodOf(latitude, longitude) {
  if (typeof latitude !== 'number' || typeof longitude !== 'number') return null;
  let best = null;
  let bestMeters = MAX_METERS;
  for (const [name, lat, lng] of NEIGHBORHOODS) {
    const meters = distanceMeters([longitude, latitude], [lng, lat]);
    if (meters <= bestMeters) { best = name; bestMeters = meters; }
  }
  return best;
}

module.exports = { NEIGHBORHOODS, neighborhoodOf, MAX_METERS };
