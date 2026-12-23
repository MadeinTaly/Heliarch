'use strict';

// Tabella colori dell'app originale (profilo "Barriera corallina intermedia"): { fascia: { condizione: { A, B, W } } },
// intensità già inclusa nei canali. Tramonto a metà dell'app: senza Power separata restava troppo forte.
const SCHEDULE = {
  sunrise:   { clear: {A:0,B:100,W:0},    cloudy: {A:0,B:80,W:0} },
  morning:   { clear: {A:0,B:100,W:20},   cloudy: {A:0,B:80,W:16} },
  day:       { clear: {A:100,B:100,W:80}, cloudy: {A:80,B:80,W:64} },
  afternoon: { clear: {A:50,B:100,W:20},  cloudy: {A:40,B:80,W:16} },
  sunset:    { clear: {A:5,B:25,W:3},     cloudy: {A:4,B:20,W:2} }
};

module.exports = { SCHEDULE };
