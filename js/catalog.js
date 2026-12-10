(function() {
  "use strict";

  const MODULE_GROUPS = [
    {
      title: "Liaisons & Commandes",
      items: [
        { type: "jumper", label: "Cavalier blanc", sub: "Pont R ≈ 0 Ω", value: 0.01, power: null },
        { type: "switch", label: "Interrupteur", sub: "À bascule", value: 0, closed: true },
        { type: "pushbutton", label: "Poussoir", sub: "Contact NO", value: 0, closed: false },
        { type: "fuse", label: "Fusible", sub: "250 mA", iMax: 0.25, rOn: 0.2, blown: false },
        { type: "pot", label: "Potentiomètre", sub: "1 kΩ réglable", maxR: 1000, ratio: 0.5 },
        { type: "pot", label: "Potentiomètre", sub: "10 kΩ réglable", maxR: 10000, ratio: 0.5 }
      ]
    },
    {
      title: "Résistances 2 W",
      items: [
        { type: "resistor", label: "100 Ω", sub: "2 W", value: 100, power: 2 },
        { type: "resistor", label: "330 Ω", sub: "2 W", value: 330, power: 2 },
        { type: "resistor", label: "470 Ω", sub: "2 W", value: 470, power: 2 },
        { type: "resistor", label: "1 kΩ", sub: "2 W", value: 1000, power: 2 },
        { type: "resistor", label: "1,5 kΩ", sub: "2 W", value: 1500, power: 2 },
        { type: "resistor", label: "3,3 kΩ", sub: "2 W", value: 3300, power: 2 },
        { type: "resistor", label: "4,7 kΩ", sub: "2 W", value: 4700, power: 2 }
      ]
    },
    {
      title: "Résistances 0,5 W",
      items: [
        { type: "resistor", label: "22 kΩ", sub: "0,5 W", value: 22000, power: 0.5 },
        { type: "resistor", label: "39 kΩ", sub: "0,5 W", value: 39000, power: 0.5 },
        { type: "resistor", label: "47 kΩ", sub: "0,5 W", value: 47000, power: 0.5 },
        { type: "resistor", label: "100 kΩ", sub: "0,5 W", value: 100000, power: 0.5 },
        { type: "resistor", label: "1 MΩ", sub: "0,5 W", value: 1000000, power: 0.5 }
      ],
      hasCustomResistor: true
    },
    {
      title: "Lampes, Bobines & Capteurs",
      items: [
        { type: "lamp", label: "Lampe 6 V", sub: "0,3 A · 20 Ω", vNom: 6, iNom: 0.3, rCold: 4, rHot: 20, power: 1.8 },
        { type: "lamp", label: "Lampe 12 V", sub: "0,1 A · 120 Ω", vNom: 12, iNom: 0.1, rCold: 20, rHot: 120, power: 1.2 },
        { type: "inductor", label: "10 mH", sub: "Bobine · 1 Ω", value: 10e-3, rSeries: 1.0 },
        { type: "inductor", label: "100 mH", sub: "Bobine · 5 Ω", value: 100e-3, rSeries: 5.0 },
        { type: "ldr", label: "LDR", sub: "Photorésistance", light: 0.5, rDark: 100000, rLight: 200 }
      ]
    },
    {
      title: "Condensateurs & Semi-conducteurs",
      items: [
        { type: "capacitor_np", label: "1 µF", sub: "Non polarisé", value: 1e-6, maxV: 63 },
        { type: "capacitor_np", label: "10 µF", sub: "Non polarisé", value: 10e-6, maxV: 63 },
        { type: "capacitor", label: "470 µF", sub: "16 V polarisé", value: 470e-6, maxV: 16 },
        { type: "zener", label: "ZPD 6.2", sub: "Zener 6,2 V", vz: 6.2, vf: 0.7 },
        { type: "diode", label: "1N4007", sub: "Diode 0,7 V", vf: 0.7 },
        { type: "led", label: "DEL Rouge", sub: "Vf ≈ 1,8 V", color: "red", vf: 1.8 },
        { type: "led", label: "DEL Verte", sub: "Vf ≈ 2,1 V", color: "green", vf: 2.1 }
      ]
    }
  ];

  
function formatResistance(r) {
    if (r >= 1e6) return (r / 1e6).toFixed(r % 1e6 === 0 ? 0 : 1) + " MΩ";
    if (r >= 1e3) return (r / 1e3).toFixed(r % 1e3 === 0 ? 0 : 1).replace(".", ",") + " kΩ";
    return Math.round(r) + " Ω";
  }

  function getSymbolSvg(spec, small = false) {
    const w = small ? 26 : 44, h = small ? 11 : 22, stroke = "#111827";
    const pa = `width="${w}" height="${h}" viewBox="0 0 44 22" preserveAspectRatio="xMidYMid meet"`;
    if (spec.type === "jumper") return `<svg ${pa}><line x1="2" y1="11" x2="42" y2="11" stroke="${stroke}" stroke-width="3"/></svg>`;
    if (spec.type === "resistor") return `<svg ${pa}><line x1="2" y1="11" x2="10" y2="11" stroke="${stroke}" stroke-width="2"/><rect x="10" y="6" width="24" height="10" fill="none" stroke="${stroke}" stroke-width="2"/><line x1="34" y1="11" x2="42" y2="11" stroke="${stroke}" stroke-width="2"/></svg>`;
    if (spec.type === "pot") return `<svg ${pa}><line x1="2" y1="12" x2="10" y2="12" stroke="${stroke}" stroke-width="2"/><rect x="10" y="7" width="24" height="10" fill="none" stroke="${stroke}" stroke-width="2"/><line x1="34" y1="12" x2="42" y2="12" stroke="${stroke}" stroke-width="2"/><line x1="15" y1="20" x2="29" y2="3" stroke="${stroke}" stroke-width="1.8"/><polygon points="29,3 24,5 27,8" fill="${stroke}"/></svg>`;
    if (spec.type === "switch") return `<svg ${pa}><line x1="2" y1="13" x2="13" y2="13" stroke="${stroke}" stroke-width="2"/><circle cx="14" cy="13" r="2" fill="${stroke}"/><line x1="15" y1="12" x2="29" y2="${spec.closed === false ? 5 : 13}" stroke="${stroke}" stroke-width="2.2"/><circle cx="30" cy="13" r="2" fill="${stroke}"/><line x1="31" y1="13" x2="42" y2="13" stroke="${stroke}" stroke-width="2"/></svg>`;
    if (spec.type === "pushbutton") {
      const yBar = spec.closed ? 13 : 7;
      return `<svg ${pa}><line x1="2" y1="14" x2="13" y2="14" stroke="${stroke}" stroke-width="2"/><circle cx="14" cy="14" r="2" fill="${stroke}"/><circle cx="30" cy="14" r="2" fill="${stroke}"/><line x1="31" y1="14" x2="42" y2="14" stroke="${stroke}" stroke-width="2"/><line x1="12" y1="${yBar}" x2="32" y2="${yBar}" stroke="${stroke}" stroke-width="2.2"/><line x1="22" y1="${yBar}" x2="22" y2="2" stroke="${stroke}" stroke-width="1.8"/><line x1="18" y1="2" x2="26" y2="2" stroke="${stroke}" stroke-width="2"/></svg>`;
    }
    if (spec.type === "fuse") {
      const lineCol = spec.blown ? "#dc2626" : stroke;
      return `<svg ${pa}><line x1="2" y1="11" x2="10" y2="11" stroke="${stroke}" stroke-width="2"/><rect x="10" y="6" width="24" height="10" fill="none" stroke="${stroke}" stroke-width="2"/><line x1="10" y1="11" x2="34" y2="11" stroke="${lineCol}" stroke-width="1.8" ${spec.blown ? 'stroke-dasharray="3 3"' : ""}/><line x1="34" y1="11" x2="42" y2="11" stroke="${stroke}" stroke-width="2"/></svg>`;
    }
    if (spec.type === "lamp") {
      const fill = spec.glow > 0.08 ? `rgba(250,204,21,${Math.min(0.75, spec.glow)})` : "none";
      return `<svg ${pa}><line x1="2" y1="11" x2="13" y2="11" stroke="${stroke}" stroke-width="2"/><circle cx="22" cy="11" r="9" fill="${fill}" stroke="${stroke}" stroke-width="2"/><line x1="15.8" y1="4.8" x2="28.2" y2="17.2" stroke="${stroke}" stroke-width="1.8"/><line x1="28.2" y1="4.8" x2="15.8" y2="17.2" stroke="${stroke}" stroke-width="1.8"/><line x1="31" y1="11" x2="42" y2="11" stroke="${stroke}" stroke-width="2"/></svg>`;
    }
    if (spec.type === "inductor") return `<svg ${pa}><line x1="2" y1="14" x2="8" y2="14" stroke="${stroke}" stroke-width="2"/><path d="M8,14 A3.5,5 0 0,1 15,14 A3.5,5 0 0,1 22,14 A3.5,5 0 0,1 29,14 A3.5,5 0 0,1 36,14" fill="none" stroke="${stroke}" stroke-width="2"/><line x1="36" y1="14" x2="42" y2="14" stroke="${stroke}" stroke-width="2"/></svg>`;
    if (spec.type === "ldr") return `<svg ${pa}><line x1="2" y1="13" x2="10" y2="13" stroke="${stroke}" stroke-width="2"/><rect x="10" y="8" width="24" height="10" fill="none" stroke="${stroke}" stroke-width="2"/><line x1="34" y1="13" x2="42" y2="13" stroke="${stroke}" stroke-width="2"/><line x1="15" y1="1" x2="20" y2="6" stroke="#d97706" stroke-width="1.6"/><polygon points="20,6 17,5 19,3" fill="#d97706"/><line x1="22" y1="1" x2="27" y2="6" stroke="#d97706" stroke-width="1.6"/><polygon points="27,6 24,5 26,3" fill="#d97706"/></svg>`;
    if (spec.type === "capacitor_np") return `<svg ${pa}><line x1="2" y1="11" x2="19" y2="11" stroke="${stroke}" stroke-width="2"/><line x1="19" y1="3" x2="19" y2="19" stroke="${stroke}" stroke-width="2.4"/><line x1="25" y1="3" x2="25" y2="19" stroke="${stroke}" stroke-width="2.4"/><line x1="25" y1="11" x2="42" y2="11" stroke="${stroke}" stroke-width="2"/></svg>`;
    if (spec.type === "capacitor") return `<svg ${pa}><line x1="2" y1="11" x2="18" y2="11" stroke="${stroke}" stroke-width="2"/><line x1="18" y1="3" x2="18" y2="19" stroke="${stroke}" stroke-width="2.5"/><rect x="23" y="3" width="3.5" height="16" fill="${stroke}"/><line x1="26.5" y1="11" x2="42" y2="11" stroke="${stroke}" stroke-width="2"/><text x="6" y="7" font-size="8" font-weight="bold" fill="#b91c1c">+</text></svg>`;
    if (spec.type === "diode") return `<svg ${pa}><line x1="2" y1="11" x2="42" y2="11" stroke="${stroke}" stroke-width="2"/><polygon points="15,4 15,18 28,11" fill="${stroke}"/><line x1="28" y1="4" x2="28" y2="18" stroke="${stroke}" stroke-width="2.5"/></svg>`;
    if (spec.type === "zener") return `<svg ${pa}><line x1="2" y1="11" x2="42" y2="11" stroke="${stroke}" stroke-width="2"/><polygon points="15,4 15,18 28,11" fill="${stroke}"/><polyline points="25,4 28,4 28,18 31,18" fill="none" stroke="${stroke}" stroke-width="2.2"/></svg>`;
    if (spec.type === "led") {
      const col = spec.color === "green" ? "#10b981" : "#dc2626";
      return `<svg ${pa}><line x1="2" y1="12" x2="42" y2="12" stroke="${stroke}" stroke-width="2"/><polygon points="14,5 14,19 26,12" fill="${col}" stroke="${stroke}" stroke-width="1.2"/><line x1="26" y1="5" x2="26" y2="19" stroke="${stroke}" stroke-width="2.2"/><line x1="22" y1="4" x2="26" y2="1" stroke="${col}" stroke-width="1.5"/><line x1="27" y1="6" x2="31" y2="3" stroke="${col}" stroke-width="1.5"/></svg>`;
    }
    return "";
  }

  