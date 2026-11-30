/* ------------------------------------------------------------------ *
 *  FixCall – static demo data                                         *
 * ------------------------------------------------------------------ */
const DATA = {
  ownerName: 'Mr. Gunasekar',

  buildings: ['Adyar', 'Velachery', 'Thoraipakkam'],

  // Aliases used in fuzzy building detection
  buildingAliases: {
    adyar: 'Adyar', adaya: 'Adyar', adaiyar: 'Adyar',
    velachery: 'Velachery', velacheri: 'Velachery', velachary: 'Velachery',
    thoraipakkam: 'Thoraipakkam', thorai: 'Thoraipakkam',
    tpp: 'Thoraipakkam', thirupakkam: 'Thoraipakkam', thoraip: 'Thoraipakkam',
    'அடையார்': 'Adyar',
    'வேளச்சேரி': 'Velachery',
    'துரைப்பாக்கம்': 'Thoraipakkam'
  },

  workers: [
    {
      id: 1, name: 'Ravi', trade: 'AC mechanic',
      phone: '+91 98765 11111', language: 'Tamil',
      buildings: ['Adyar', 'Velachery', 'Thoraipakkam']
    },
    {
      id: 2, name: 'Kumar', trade: 'Electrician',
      phone: '+91 98765 33333', language: 'Tamil',
      buildings: ['Adyar', 'Velachery', 'Thoraipakkam']
    },
    {
      id: 3, name: 'Selvam', trade: 'Plumber',
      phone: '+91 98765 22222', language: 'Tamil',
      buildings: ['Adyar', 'Velachery']
    },
    {
      id: 4, name: 'Lakshmi', trade: 'Housekeeping',
      phone: '+91 98765 44444', language: 'Tamil',
      buildings: ['Adyar', 'Thoraipakkam']
    },
    {
      id: 5, name: 'Murugan', trade: 'Carpenter',
      phone: '+91 98765 55555', language: 'Tamil',
      buildings: ['Velachery', 'Thoraipakkam']
    },
    {
      id: 6, name: 'Arjun', trade: 'Security',
      phone: '+91 98765 66666', language: 'Hindi',
      buildings: ['Adyar', 'Velachery', 'Thoraipakkam']
    }
  ],

  rooms: [
    { id: 'A14',   building: 'Adyar',         number: '14',  appliances: ['AC', 'fan'] },
    { id: 'A101',  building: 'Adyar',         number: '101', appliances: ['AC', 'fan', 'geyser'] },
    { id: 'A201',  building: 'Adyar',         number: '201', appliances: ['fan', 'TV'] },
    { id: 'V101',  building: 'Velachery',     number: '101', appliances: ['AC', 'fan'] },
    { id: 'V205',  building: 'Velachery',     number: '205', appliances: ['AC', 'fan', 'geyser'] },
    { id: 'T110',  building: 'Thoraipakkam', number: '110', appliances: ['AC', 'fan'] },
    { id: 'T301',  building: 'Thoraipakkam', number: '301', appliances: ['fan', 'fridge'] }
  ]
};
