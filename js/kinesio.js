// Kinésiologie : l'anatomie fonctionnelle et les repères de programmation, en une seule source.
// - Muscles (ceux de la planche, body.js) : origine, insertion, fonctions, portions et l'exercice de l'app qui vise chacune.
// - Mouvements articulaires et plans : flexion, extension, abduction… et les plans sagittal, frontal, transversal.
// - Patterns (motion.js) : articulations et action en concentrique / excentrique, plan, poly- ou mono-articulaire,
//   profil de résistance, articulations sollicitées, stabilité demandée ; rôles des muscles : biomech.js.
// - Exercices : déduits du pattern, des muscles (moves.js) et du matériel (data.js), avec une petite table d'exceptions
//   là où ça change la décision (développé incliné, curl incliné, curl marteau, extension nuque, mollets assis…).
// - Erreurs fréquentes et leur conséquence (affichées dans la démo, js/demo.js).
// - Repères chiffrés (volume, intensité, fréquence, densité, progression, délestage) : utilisés par les écrans, le moteur
//   (planner.js, engine.js) et les consignes de l'IA.
// Aucun affichage ici : tout est testé dans Node. Textes rédigés pour l'app, à partir de connaissances générales.
import { EXERCISES, EQUIP } from "./data.js";
import { patternOf } from "./motion.js";
import { moveOf, sayOf } from "./moves.js";
import { roles } from "./biomech.js";
import { state } from "./store.js";

const norm = s => String(s || "").toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "");

/* ---------- Repères chiffrés ---------- */
// Volume : séries effectives par muscle et par semaine (un muscle qui aide compte pour moitié, comme weeklySets)
export const VOLUME = { debutant: [10, 12], intermediaire: [12, 16], avance: [16, 20] };
export const volumeTarget = (experience = state.profile?.experience) => VOLUME[experience] || VOLUME.intermediaire;
// Intensité : % du maximum sur une répétition (1RM) et répétitions correspondantes
export const INTENSITY = {
  force: { pct: [80, 100], reps: [1, 5], name: "Force" },
  hypertrophie: { pct: [60, 80], reps: [6, 12], name: "Hypertrophie" },
  endurance: { pct: [40, 60], reps: [12, 20], name: "Endurance musculaire" },
};
export const FREQUENCY = [2, 3]; // fois par semaine et par muscle
// Densité : repos entre les séries (secondes)
export const DENSITY = { force: [180, 300], hypertrophie: [60, 180] };
export const PROGRESSION = ["la charge", "les répétitions", "la densité (moins de repos)", "la qualité du mouvement (amplitude, tempo)"];
export const DELOAD_EVERY = [4, 8]; // semaines entre deux délestages
// Zone d'intensité d'une charge : pct du 1RM estimé → force, hypertrophie, endurance (ou sous l'endurance)
export function intensityZone(pct) {
  if (!(pct > 0)) return null;
  if (pct >= 80) return "force";
  if (pct >= 60) return "hypertrophie";
  if (pct >= 40) return "endurance";
  return "leger";
}
// Dans quelle zone tombe une fourchette de reps (repère : 1-5 force, 6-12 hypertrophie, 12-20 endurance)
export const repsZone = reps => (reps <= 5 ? "force" : reps <= 12 ? "hypertrophie" : "endurance");

/* ---------- Mouvements articulaires et plans ---------- */
// Chaque notion est illustrée par la démo animée d'un exercice de l'app (ex)
export const PLANES = {
  sagittal: { name: "Plan sagittal", axis: "axe transversal (de gauche à droite)", def: "Coupe le corps en une moitié gauche et une moitié droite : les mouvements vers l'avant et l'arrière.", ex: "curl" },
  frontal: { name: "Plan frontal", axis: "axe sagittal (d'avant en arrière)", def: "Coupe le corps en un avant et un arrière : les mouvements sur les côtés.", ex: "lateral" },
  transversal: { name: "Plan transversal", axis: "axe vertical (de la tête aux pieds)", def: "Coupe le corps en un haut et un bas : les rotations et les mouvements à l'horizontale.", ex: "fly" },
};
export const ACTIONS = {
  flexion: { name: "Flexion", plane: "sagittal", def: "Fermer l'angle d'une articulation : plier le coude, monter le genou vers le buste.", ex: "curl" },
  extension: { name: "Extension", plane: "sagittal", def: "Ouvrir l'angle, revenir à la position droite : tendre le coude, redresser la hanche.", ex: "pushdown" },
  hyperextension: { name: "Hyperextension", plane: "sagittal", def: "Aller au-delà de la position droite : cambrer le dos, emmener la jambe en arrière.", ex: "back_ext" },
  abduction: { name: "Abduction", plane: "frontal", def: "Écarter un membre de l'axe du corps : lever le bras sur le côté.", ex: "lateral" },
  adduction: { name: "Adduction", plane: "frontal", def: "Rapprocher un membre de l'axe du corps : ramener les bras le long du corps, serrer les cuisses.", ex: "lat_pull" },
  h_adduction: { name: "Adduction horizontale", plane: "transversal", def: "Bras à l'horizontale, les ramener devant toi : le geste de l'écarté.", ex: "pec_deck" },
  h_abduction: { name: "Abduction horizontale", plane: "transversal", def: "Bras à l'horizontale, les ouvrir vers l'arrière : le geste de l'oiseau.", ex: "rear_delt" },
  rot_int: { name: "Rotation interne", plane: "transversal", def: "Tourner un membre vers l'intérieur, autour de son axe.", ex: "pec_deck" },
  rot_ext: { name: "Rotation externe", plane: "transversal", def: "Tourner un membre vers l'extérieur : le geste du face pull en fin de mouvement.", ex: "face_pull" },
  dorsiflexion: { name: "Dorsiflexion", plane: "sagittal", def: "Remonter la pointe du pied vers le tibia : le genou passe devant la cheville en bas d'un squat.", ex: "squat" },
  plantarflexion: { name: "Flexion plantaire", plane: "sagittal", def: "Pointer le pied, monter sur la pointe : le geste des mollets.", ex: "calf" },
  elevation: { name: "Élévation", plane: "frontal", def: "Monter les omoplates vers les oreilles : le haussement d'épaules.", ex: "shrug" },
  retraction: { name: "Rétraction", plane: "transversal", def: "Serrer les omoplates l'une vers l'autre : la fin d'un rowing.", ex: "chest_row" },
};
// Contraction : concentrique (le muscle se raccourcit), excentrique (il freine en s'allongeant), isométrique (il tient)
export const CONTRACTIONS = {
  concentrique: "Le muscle se raccourcit en produisant la force : la montée d'un curl.",
  excentrique: "Le muscle freine en s'allongeant : la descente d'un curl. C'est la phase qui abîme le plus les fibres, donc la plus utile à contrôler.",
  isometrique: "Le muscle tient sans bouger : le gainage.",
};

/* ---------- Muscles (planche d'anatomie) ---------- */
// parts : portions (ou fonctions) avec l'exercice de l'app qui vise chacune (best) ; stretch / short : positions où le
// muscle est étiré ou raccourci ; plain : le nom de tous les jours
export const MUSCLE_INFO = {
  pecs: { plain: "les pectoraux",
    origin: "Clavicule (moitié interne), sternum et cartilages des côtes.",
    insertion: "Haut de l'humérus, sur le bord externe de la gouttière du biceps.",
    functions: ["Ramène le bras devant toi (adduction horizontale).", "Tourne le bras vers l'intérieur (rotation interne).", "Monte le bras vers l'avant, surtout le haut des pecs (flexion de l'épaule)."],
    parts: [
      { k: "clav", name: "Faisceau claviculaire", plain: "le haut des pecs", from: "part de la clavicule", action: "monte le bras vers l'avant et le haut (flexion de l'épaule)", best: ["incline", "incline_db", "low_fly"] },
      { k: "sterno", name: "Faisceau sterno-costal", plain: "le milieu et le bas des pecs", from: "part du sternum et des côtes", action: "ramène le bras devant toi (adduction horizontale)", best: ["bench", "db_bench", "fly"] },
    ],
    stretch: "Étirés coudes derrière le buste : le bas d'un développé haltères ou d'un écarté.",
    short: "Raccourcis mains jointes devant la poitrine : la fin d'un pec deck." },
  delts: { plain: "les épaules",
    origin: "Clavicule (avant), acromion (côté) et épine de l'omoplate (arrière).",
    insertion: "Tubérosité deltoïdienne, au milieu du bras côté extérieur.",
    functions: ["Monte le bras devant (avant), sur le côté (milieu) ou le tire en arrière (arrière).", "Stabilise l'épaule dans tous les mouvements des bras."],
    parts: [
      { k: "ant", name: "Deltoïde antérieur", plain: "l'avant de l'épaule", from: "part de la clavicule", action: "monte le bras devant toi (flexion de l'épaule)", best: ["ohp", "db_press"] },
      { k: "lat", name: "Deltoïde latéral", plain: "le milieu de l'épaule", from: "part de l'acromion", action: "écarte le bras sur le côté (abduction) : c'est lui qui donne la largeur", best: ["lateral", "cable_lateral"] },
      { k: "post", name: "Deltoïde postérieur", plain: "l'arrière de l'épaule", from: "part de l'épine de l'omoplate", action: "ouvre le bras vers l'arrière (abduction horizontale)", best: ["rear_delt", "face_pull"] },
    ],
    stretch: "L'avant est étiré bras derrière le corps, l'arrière bras croisé devant.",
    short: "Le milieu est raccourci bras levé sur le côté, à hauteur d'épaule." },
  traps: { plain: "les trapèzes",
    origin: "Base du crâne et vertèbres du cou et du dos, jusqu'au milieu du dos.",
    insertion: "Clavicule, acromion et épine de l'omoplate.",
    functions: ["Haussent les épaules (partie haute).", "Serrent les omoplates (partie moyenne).", "Abaissent les omoplates et les font pivoter quand le bras se lève (partie basse)."],
    parts: [
      { k: "upper", name: "Trapèze supérieur", plain: "le haut, près du cou", from: "part de la base du crâne et du cou", action: "monte les épaules vers les oreilles (élévation)", best: ["shrug", "bar_shrug"] },
      { k: "middle", name: "Trapèze moyen", plain: "le milieu, entre les omoplates", from: "part des premières vertèbres du dos", action: "serre les omoplates (rétraction)", best: ["chest_row", "face_pull"] },
      { k: "lower", name: "Trapèze inférieur", plain: "le bas, en V", from: "part des vertèbres du milieu du dos", action: "abaisse les omoplates et les fait pivoter vers le haut", best: ["face_pull", "pullup"] },
    ],
    stretch: "Étirés tête penchée sur le côté, épaule basse.",
    short: "Raccourcis épaules hautes et omoplates serrées." },
  lats: { plain: "le dos",
    origin: "Vertèbres du bas du dos, bassin (crête iliaque) et dernières côtes.",
    insertion: "Avant de l'humérus, au fond de la gouttière du biceps.",
    functions: ["Ramène le bras vers le bas (adduction : tirage vertical).", "Ramène le bras vers l'arrière (extension : rowing).", "Tourne le bras vers l'intérieur."],
    parts: [
      { k: "width", name: "Largeur du dos", plain: "le grand dorsal, côté largeur", from: "fibres qui descendent du bras vers le bassin", action: "ramène les bras de haut en bas (tirage vertical)", best: ["pullup", "lat_pull"] },
      { k: "thick", name: "Épaisseur du dos", plain: "le milieu du dos, avec les rhomboïdes et le trapèze moyen", from: "fibres basses du grand dorsal et muscles entre les omoplates", action: "tire les coudes vers l'arrière, omoplates serrées (tirage horizontal)", best: ["row", "cable_row"] },
    ],
    stretch: "Étirés bras au-dessus de la tête : le haut d'une traction, un pull-over.",
    short: "Raccourcis coudes derrière le buste : la fin d'un rowing." },
  biceps: { plain: "les biceps",
    origin: "Deux chefs sur l'omoplate : le long au-dessus de l'épaule, le court sur l'apophyse coracoïde.",
    insertion: "Radius, juste sous le coude (tubérosité bicipitale).",
    functions: ["Plie le coude (flexion).", "Tourne la paume vers le haut (supination).", "Aide à monter le bras devant toi."],
    parts: [
      { k: "long", name: "Chef long", plain: "l'extérieur du biceps", from: "part au-dessus de l'épaule", action: "travaille le plus quand le bras est en arrière du corps (étiré)", best: ["incline_curl", "curl"] },
      { k: "short", name: "Chef court", plain: "l'intérieur du biceps", from: "part de l'apophyse coracoïde", action: "travaille le plus bras devant le corps", best: ["preacher", "spider_curl"] },
      { k: "brach", name: "Brachial", plain: "le muscle sous le biceps", from: "part du milieu de l'humérus", action: "plie le coude quelle que soit la prise ; la prise neutre (pouces en haut) le met en avant", best: ["hammer"] },
    ],
    stretch: "Étirés bras en arrière, coude tendu : le bas d'un curl incliné.",
    short: "Raccourcis coude plié, bras devant : le haut d'un spider curl." },
  triceps: { plain: "les triceps",
    origin: "Chef long : omoplate, sous l'épaule ; chefs latéral et médial : arrière de l'humérus.",
    insertion: "Olécrane, la pointe du coude.",
    functions: ["Tend le coude (extension).", "Le chef long ramène aussi le bras vers le bas et l'arrière."],
    parts: [
      { k: "long", name: "Chef long", plain: "l'intérieur et le volume du triceps", from: "part de l'omoplate (il croise l'épaule)", action: "étiré bras au-dessus de la tête : c'est là qu'il travaille le plus", best: ["overhead_ext", "cable_overhead"] },
      { k: "lat", name: "Chefs latéral et médial", plain: "le fer à cheval, côté extérieur", from: "partent de l'humérus", action: "tendent le coude, surtout coudes le long du corps", best: ["pushdown", "close_grip"] },
    ],
    stretch: "Étirés bras au-dessus de la tête, coude plié.",
    short: "Raccourcis bras tendu le long du corps." },
  forearms: { plain: "les avant-bras",
    origin: "Épicondyles de l'humérus : les fléchisseurs à l'intérieur du coude, les extenseurs à l'extérieur.",
    insertion: "Os du poignet, de la main et des doigts.",
    functions: ["Plient et tendent le poignet et les doigts : la poigne.", "Le long supinateur aide à plier le coude, prise neutre."],
    parts: [
      { k: "flex", name: "Fléchisseurs", plain: "la face intérieure", from: "partent de l'intérieur du coude", action: "plient le poignet et serrent la poigne", best: ["wrist_curl", "farmer"] },
      { k: "brachiorad", name: "Long supinateur", plain: "le dessus de l'avant-bras", from: "part du bas de l'humérus", action: "plie le coude, surtout prise neutre", best: ["hammer"] },
    ],
    stretch: "Étirés poignet tendu en arrière, bras tendu.",
    short: "Raccourcis poing serré, poignet plié." },
  abs: { plain: "les abdos",
    origin: "Pubis, le bas du bassin.",
    insertion: "Cartilages des 5e à 7e côtes et bas du sternum.",
    functions: ["Enroulent le buste (flexion du tronc).", "Retiennent la cambrure (anti-extension) : le gainage.", "Aident à souffler fort."],
    parts: [
      { k: "upper", name: "Enroulement du buste", plain: "le haut bouge vers le bassin", from: "le grand droit, côtes vers le bassin", action: "enroule le buste, bassin fixe", best: ["crunch", "cable_crunch"] },
      { k: "lower", name: "Enroulement du bassin", plain: "le bassin bouge vers les côtes", from: "le grand droit, bassin vers les côtes", action: "enroule le bassin, buste fixe", best: ["hanging_raise", "leg_raise"] },
      { k: "deep", name: "Gainage (transverse)", plain: "la ceinture profonde", from: "le transverse et le grand droit", action: "tient le tronc droit contre la charge", best: ["plank", "ab_wheel"] },
    ],
    stretch: "Étirés dos cambré, bras au-dessus de la tête.",
    short: "Raccourcis buste enroulé." },
  obliques: { plain: "les obliques",
    origin: "Côtes du bas (obliques externes) ; bassin et fascia du dos (obliques internes).",
    insertion: "Ligne blanche et bassin (externes) ; dernières côtes (internes).",
    functions: ["Tournent et inclinent le buste.", "Empêchent le tronc de tourner sous la charge (anti-rotation)."],
    parts: [
      { k: "rot", name: "Rotation", plain: "tourner le buste", from: "obliques externe d'un côté et interne de l'autre", action: "font pivoter le buste", best: ["russian_twist", "bicycle"] },
      { k: "antirot", name: "Anti-rotation", plain: "résister à la rotation", from: "les obliques et le transverse", action: "gardent le buste face à l'avant malgré la traction", best: ["pallof", "side_plank"] },
    ],
    stretch: "Étirés buste penché et tourné du côté opposé.",
    short: "Raccourcis buste incliné de leur côté." },
  lowerback: { plain: "les lombaires",
    origin: "Bassin (sacrum, crête iliaque) et vertèbres du bas du dos.",
    insertion: "Vertèbres, côtes et base du crâne : des colonnes le long de la colonne vertébrale.",
    functions: ["Redressent le dos (extension du tronc).", "Surtout stabilisateurs en musculation : ils gardent le dos plat sous la charge."],
    parts: [
      { k: "ext", name: "Érecteurs du rachis", plain: "les muscles qui longent la colonne", from: "du bassin jusqu'à la nuque", action: "redressent le buste", best: ["back_ext", "superman"] },
      { k: "hold", name: "Gainage du dos", plain: "tenir le dos plat", from: "les mêmes, en isométrie", action: "empêchent le dos de s'arrondir sous la barre", best: ["bird_dog", "deadlift"] },
    ],
    stretch: "Étirés dos rond, genoux vers la poitrine.",
    short: "Raccourcis dos légèrement cambré." },
  glutes: { plain: "les fessiers",
    origin: "Arrière du bassin, sacrum et coccyx.",
    insertion: "Haut du fémur (tubérosité glutéale) et bandelette ilio-tibiale.",
    functions: ["Tendent la hanche : ramènent la cuisse en arrière, redressent le bassin.", "Tournent la cuisse vers l'extérieur."],
    parts: [
      { k: "long", name: "Hanche fléchie", plain: "les fessiers étirés", from: "le grand fessier en position longue", action: "redressent la hanche depuis une flexion profonde", best: ["rdl", "bulgarian"] },
      { k: "short", name: "Hanche tendue", plain: "les fessiers contractés", from: "le grand fessier en position courte", action: "serrent en fin d'extension de hanche", best: ["hip_thrust", "glute_bridge"] },
    ],
    stretch: "Étirés hanche fléchie : le bas d'un soulevé roumain ou d'une fente.",
    short: "Raccourcis hanche tendue : le haut d'un hip thrust." },
  quads: { plain: "les quadriceps",
    origin: "Droit fémoral : bassin, au-dessus de la hanche ; les trois vastes : fémur.",
    insertion: "Rotule, puis tibia par le tendon rotulien.",
    functions: ["Tendent le genou (extension).", "Le droit fémoral monte aussi la cuisse (flexion de hanche)."],
    parts: [
      { k: "vasti", name: "Les trois vastes", plain: "l'essentiel de la cuisse", from: "partent du fémur", action: "tendent le genou, quelle que soit la position de la hanche", best: ["squat", "leg_press"] },
      { k: "rf", name: "Droit fémoral", plain: "le milieu de la cuisse", from: "part du bassin (il croise la hanche)", action: "travaille peu au squat (la hanche se ferme) : il préfère le leg extension", best: ["leg_ext"] },
    ],
    stretch: "Étirés genou plié, hanche tendue : la jambe arrière d'une fente.",
    short: "Raccourcis genou tendu : le haut d'un leg extension." },
  hams: { plain: "les ischios",
    origin: "Ischion, l'os sur lequel tu t'assois ; le chef court du biceps fémoral part du fémur.",
    insertion: "Tibia et péroné, sous le genou.",
    functions: ["Tendent la hanche.", "Plient le genou : ils croisent deux articulations."],
    parts: [
      { k: "hip", name: "Côté hanche", plain: "les ischios qui tendent la hanche", from: "depuis l'ischion", action: "redressent le buste, genoux presque tendus (charnière de hanche)", best: ["rdl", "good_morning"] },
      { k: "knee", name: "Côté genou", plain: "les ischios qui plient le genou", from: "jusqu'au tibia", action: "ramènent le talon vers les fessiers ; assis, ils sont plus étirés", best: ["seated_leg_curl", "leg_curl", "nordic"] },
    ],
    stretch: "Étirés hanche fléchie et genou tendu : le bas d'un soulevé roumain.",
    short: "Raccourcis genou plié, hanche tendue." },
  adductors: { plain: "les adducteurs",
    origin: "Pubis et ischion.",
    insertion: "Face interne du fémur, sur toute sa longueur.",
    functions: ["Rapprochent les cuisses (adduction).", "Le grand adducteur aide à tendre la hanche, en bas d'un squat."],
    parts: [
      { k: "add", name: "Adduction", plain: "serrer les cuisses", from: "depuis le pubis", action: "ramènent la cuisse vers l'autre", best: ["adductor"] },
      { k: "ext", name: "Grand adducteur", plain: "le gros adducteur, côté arrière", from: "depuis l'ischion", action: "aide à remonter d'un squat profond ou d'un soulevé sumo", best: ["sumo_deadlift", "squat"] },
    ],
    stretch: "Étirés jambes écartées.",
    short: "Raccourcis cuisses serrées." },
  abductors: { plain: "le moyen fessier",
    origin: "Face externe de l'aile du bassin.",
    insertion: "Grand trochanter, le haut du fémur côté extérieur.",
    functions: ["Écarte la cuisse (abduction).", "Tient le bassin à niveau quand tu es sur une jambe."],
    parts: [
      { k: "abd", name: "Abduction", plain: "écarter la cuisse", from: "depuis l'aile du bassin", action: "écarte la cuisse sur le côté", best: ["abductor", "band_walk"] },
      { k: "stab", name: "Stabilisation", plain: "tenir le bassin sur une jambe", from: "le même muscle, en soutien", action: "empêche le genou de rentrer et le bassin de tomber", best: ["bulgarian", "step_up"] },
    ],
    stretch: "Étiré jambe croisée devant l'autre.",
    short: "Raccourci jambe écartée sur le côté." },
  calves: { plain: "les mollets",
    origin: "Gastrocnémien : au-dessus du genou, sur le fémur ; soléaire : tibia et péroné, sous le genou.",
    insertion: "Talon (calcanéum), par le tendon d'Achille.",
    functions: ["Pointent le pied : tu montes sur la pointe (flexion plantaire).", "Le gastrocnémien aide à plier le genou."],
    parts: [
      { k: "gastro", name: "Gastrocnémien", plain: "le galbe du mollet", from: "part au-dessus du genou (il le croise)", action: "travaille à fond jambe tendue", best: ["calf", "press_calf"] },
      { k: "soleus", name: "Soléaire", plain: "le muscle plat dessous", from: "part sous le genou", action: "prend le relais genou fléchi (le gastrocnémien est relâché)", best: ["seated_calf"] },
    ],
    stretch: "Étirés talon sous la marche, jambe tendue.",
    short: "Raccourcis sur la pointe des pieds." },
  hipflex: { plain: "les fléchisseurs de hanche",
    origin: "Vertèbres lombaires (psoas) et creux du bassin (iliaque).",
    insertion: "Petit trochanter, en haut du fémur côté intérieur.",
    functions: ["Montent la cuisse vers le buste (flexion de hanche).", "Raidis par la position assise : un dos qui se cambre en est souvent le signe."],
    parts: [
      { k: "ilio", name: "Psoas-iliaque", plain: "le muscle profond de l'aine", from: "depuis les lombaires et le bassin", action: "monte la cuisse ; il travaille dans les relevés de jambes", best: ["hanging_raise", "leg_raise"] },
    ],
    stretch: "Étirés en fente, hanche arrière poussée vers l'avant.",
    short: "Raccourcis genou monté vers la poitrine." },
};

/* ---------- Patterns : la mécanique de chaque type de mouvement ---------- */
// joints : [articulation, action en concentrique, action en excentrique] ; plane ; multi : polyarticulaire ;
// profile : où la résistance est la plus dure (stretch : en étirement, mid : à mi-course, short : en contraction) ;
// stress : articulations sollicitées (0 à 2) ; g : groupe du générateur (planner.js) ; fn : fonction par défaut
const J = (joint, con, ecc) => ({ joint, con, ecc });
export const JOINTS = { shoulder: "épaule", elbow: "coude", wrist: "poignet", scap: "omoplates", hip: "hanche", knee: "genou", ankle: "cheville", spine: "tronc" };
export const PATTERN_INFO = {
  press_h: { joints: [J("shoulder", "adduction horizontale", "abduction horizontale"), J("elbow", "extension", "flexion")], plane: "transversal", multi: true, profile: "stretch", stress: { shoulder: 2, elbow: 1, wrist: 1 } },
  pushup: { joints: [J("shoulder", "adduction horizontale", "abduction horizontale"), J("elbow", "extension", "flexion")], plane: "transversal", multi: true, profile: "stretch", stress: { wrist: 2, shoulder: 1, elbow: 1 } },
  dips: { joints: [J("shoulder", "extension", "flexion"), J("elbow", "extension", "flexion")], plane: "sagittal", multi: true, profile: "stretch", stress: { shoulder: 2, elbow: 2 } },
  press_v: { joints: [J("shoulder", "flexion et abduction", "extension et adduction"), J("elbow", "extension", "flexion")], plane: "frontal", multi: true, profile: "stretch", stress: { shoulder: 2, elbow: 1, back: 1 } },
  raise: { joints: [J("shoulder", "abduction", "adduction")], plane: "frontal", multi: false, profile: "short", stress: { shoulder: 1 } },
  fly: { joints: [J("shoulder", "adduction horizontale", "abduction horizontale")], plane: "transversal", multi: false, profile: "mid", stress: { shoulder: 1, elbow: 1 } },
  pull_v: { joints: [J("shoulder", "adduction", "abduction"), J("elbow", "flexion", "extension")], plane: "frontal", multi: true, profile: "mid", stress: { shoulder: 1, elbow: 1 } },
  row: { joints: [J("shoulder", "extension", "flexion"), J("scap", "rétraction", "protraction"), J("elbow", "flexion", "extension")], plane: "sagittal", multi: true, profile: "short", stress: { back: 2, elbow: 1 } },
  shrug: { joints: [J("scap", "élévation", "abaissement")], plane: "frontal", multi: false, profile: "short", stress: { neck: 1 } },
  curl: { joints: [J("elbow", "flexion", "extension")], plane: "sagittal", multi: false, profile: "mid", stress: { elbow: 1, wrist: 1 } },
  tri_ext: { joints: [J("elbow", "extension", "flexion")], plane: "sagittal", multi: false, profile: "short", stress: { elbow: 1 } },
  squat: { joints: [J("hip", "extension", "flexion"), J("knee", "extension", "flexion"), J("ankle", "flexion plantaire", "dorsiflexion")], plane: "sagittal", multi: true, profile: "stretch", stress: { knee: 2, back: 1, ankle: 1 } },
  lunge: { joints: [J("hip", "extension", "flexion"), J("knee", "extension", "flexion"), J("ankle", "flexion plantaire", "dorsiflexion")], plane: "sagittal", multi: true, profile: "stretch", stress: { knee: 2, ankle: 1 } },
  legext: { joints: [J("knee", "extension", "flexion")], plane: "sagittal", multi: false, profile: "short", stress: { knee: 2 } },
  legcurl: { joints: [J("knee", "flexion", "extension")], plane: "sagittal", multi: false, profile: "mid", stress: { knee: 1 } },
  hinge: { joints: [J("hip", "extension", "flexion")], plane: "sagittal", multi: true, profile: "stretch", stress: { back: 2 } },
  bridge: { joints: [J("hip", "extension", "flexion")], plane: "sagittal", multi: false, profile: "short", stress: {} },
  calf: { joints: [J("ankle", "flexion plantaire", "dorsiflexion")], plane: "sagittal", multi: false, profile: "mid", stress: { ankle: 1 } },
  crunch: { joints: [J("spine", "flexion du tronc", "extension du tronc")], plane: "sagittal", multi: false, profile: "short", stress: { neck: 1 } },
  plank: { joints: [J("spine", "gainage (isométrique)", "gainage (isométrique)")], plane: "sagittal", multi: false, profile: "mid", iso: true, stress: {} },
};
export const PROFILES = {
  stretch: { name: "Dur en étirement", text: "La charge pèse le plus quand le muscle est allongé, en bas du mouvement." },
  mid: { name: "Dur à mi-course", text: "La charge pèse le plus au milieu du mouvement." },
  short: { name: "Dur en contraction", text: "La charge pèse le plus quand le muscle est raccourci, en fin de mouvement." },
};
export const STABILITY = {
  libre: "Libre : barre, haltères ou kettlebell ; tu tiens toi-même la trajectoire, donc plus de muscles stabilisateurs.",
  cable: "Poulie ou élastique : tension continue, trajectoire libre mais plus facile à tenir.",
  guide: "Guidé : machine ou Smith ; la trajectoire est imposée, idéal pour viser un muscle ou ménager une articulation.",
  corps: "Poids du corps : ton corps est la charge, le gainage tient la position.",
};
const stabOf = equip => (["bar", "db", "kb"].includes(equip) ? "libre" : ["cable", "band"].includes(equip) ? "cable" : ["machine", "smith"].includes(equip) ? "guide" : "corps");

/* ---------- Exercices : déduits du pattern, avec les exceptions qui changent la décision ---------- */
// Groupe du générateur selon le muscle de la bibliothèque
const GROUP_OF = { Pectoraux: "pecs", Dos: "dos", Lombaires: "dos", "Épaules": "epaules", "Trapèzes": "epaules", Biceps: "biceps", "Avant-bras": "biceps",
  Triceps: "triceps", Quadriceps: "jambes", Ischios: "jambes", "Chaîne post.": "jambes", Mollets: "jambes", Fessiers: "fessiers", Abdos: "abdos" };
// Fonction par défaut d'un pattern dans son groupe
const FN_OF = { press_h: "flat", pushup: "flat", dips: "press", press_v: "press", raise: "lateral", fly: "fly", pull_v: "vertical", row: "horizontal",
  shrug: "shrug", curl: "mid", tri_ext: "short", squat: "knee", lunge: "knee", legext: "knee", legcurl: "hams", hinge: "hip", bridge: "thrust",
  calf: "calf", crunch: "flexion", plank: "anti_ext" };
// g : groupe ; fn : fonction ; part : portion visée ; profile ; stress ; grip : prise neutre ; joints, plane, multi : autre
// mécanique que celle du pattern ; note : ce que l'exercice apporte (dit par le coach)
const X = {
  // pecs
  bench: { part: "sterno", big: true }, decline: { part: "sterno", note: "vise le bas des pecs" },
  db_bench: { part: "sterno", grip: "neutral", stress: { shoulder: 1, elbow: 1, wrist: 1 }, note: "plus d'amplitude qu'à la barre, prise neutre possible : plus doux pour les épaules" },
  chest_press: { part: "sterno", profile: "mid", stress: { shoulder: 1, elbow: 1 }, note: "trajectoire guidée : les pecs travaillent sans la peur de la barre" },
  smith_bench: { part: "sterno", stress: { shoulder: 1, elbow: 1, wrist: 1 } },
  incline: { fn: "incline", part: "clav", joints: [J("shoulder", "flexion et adduction horizontale", "extension et abduction horizontale"), J("elbow", "extension", "flexion")], note: "vise le haut des pecs (faisceau claviculaire), que le couché touche peu" },
  incline_db: { fn: "incline", part: "clav", grip: "neutral", stress: { shoulder: 1, elbow: 1, wrist: 1 }, note: "vise le haut des pecs, avec la liberté des haltères" },
  incline_machine: { fn: "incline", part: "clav", profile: "mid", stress: { shoulder: 1, elbow: 1 }, note: "le haut des pecs, trajectoire guidée" },
  smith_incline: { fn: "incline", part: "clav", stress: { shoulder: 1, elbow: 1, wrist: 1 }, note: "le haut des pecs, barre guidée" },
  close_grip: { g: "triceps", fn: "press", part: "lat", big: true, stress: { elbow: 2, wrist: 1, shoulder: 1 }, note: "une poussée lourde où les triceps mènent" },
  pec_deck: { part: "sterno", profile: "short", stress: { shoulder: 1 }, note: "isole les pecs, dur mains jointes (en contraction)" },
  fly: { part: "sterno", profile: "mid", note: "les pecs seuls, sans les triceps : ils rapprochent les bras" },
  low_fly: { fn: "fly", part: "clav", profile: "short", note: "de bas en haut : vise le haut des pecs" },
  db_fly: { part: "sterno", profile: "stretch", stress: { shoulder: 2, elbow: 1 }, note: "dur en étirement, bras ouverts : un grand étirement des pecs" },
  pullover: { g: "dos", fn: "pullover", part: "width", joints: [J("shoulder", "extension", "flexion")], plane: "sagittal", profile: "stretch", stress: { shoulder: 2, elbow: 1 }, note: "les dorsaux et les pecs étirés bras au-dessus de la tête" },
  pushup: { part: "sterno" }, incline_pushup: { part: "sterno", stress: { wrist: 1, shoulder: 1 } },
  decline_pushup: { fn: "incline", part: "clav", note: "pieds surélevés : le haut des pecs travaille plus" },
  band_press: { part: "sterno", stress: { shoulder: 1, wrist: 1 } },
  // épaules
  ohp: { part: "ant", big: true, stress: { shoulder: 2, back: 2, elbow: 1, wrist: 1 } },
  db_press: { part: "ant", grip: "neutral", stress: { shoulder: 1, elbow: 1, back: 1 } },
  arnold: { part: "ant", joints: [J("shoulder", "flexion, abduction et rotation externe", "extension, adduction et rotation interne"), J("elbow", "extension", "flexion")] },
  shoulder_machine: { part: "ant", profile: "mid", stress: { shoulder: 1, elbow: 1 }, note: "trajectoire guidée : l'avant des épaules sans rien à stabiliser" },
  smith_ohp: { part: "ant", stress: { shoulder: 2, elbow: 1, back: 1 } }, kb_press: { part: "ant", stress: { shoulder: 1, wrist: 1, back: 1 } },
  pike: { g: "epaules", fn: "press", part: "ant", joints: [J("shoulder", "flexion", "extension"), J("elbow", "extension", "flexion")], plane: "sagittal", stress: { shoulder: 2, wrist: 2 } },
  lateral: { part: "lat", note: "le milieu de l'épaule (deltoïde latéral), qui donne la largeur" },
  cable_lateral: { part: "lat", profile: "stretch", note: "le deltoïde latéral avec de la tension dès le bas" },
  lateral_machine: { part: "lat", profile: "mid", note: "le deltoïde latéral, sans élan possible" },
  front_raise: { fn: "front", part: "ant", joints: [J("shoulder", "flexion", "extension")], plane: "sagittal" },
  upright_row: { fn: "lateral", part: "lat", multi: true, stress: { shoulder: 2, wrist: 1 } },
  rear_delt: { fn: "rear", part: "post", joints: [J("shoulder", "abduction horizontale", "adduction horizontale")], profile: "short", stress: {}, note: "l'arrière de l'épaule, oublié par les développés : il équilibre l'épaule" },
  reverse_pec_deck: { fn: "rear", part: "post", joints: [J("shoulder", "abduction horizontale", "adduction horizontale")], profile: "short", stress: {}, note: "l'arrière de l'épaule, trajectoire guidée" },
  face_pull: { fn: "rear", part: "post", joints: [J("shoulder", "abduction horizontale et rotation externe", "adduction horizontale et rotation interne"), J("elbow", "flexion", "extension")], profile: "short", stress: {}, note: "l'arrière de l'épaule et les rotateurs externes : le meilleur ami des épaules" },
  band_pull_apart: { fn: "rear", part: "post", joints: [J("shoulder", "abduction horizontale", "adduction horizontale")], profile: "short", stress: {} },
  shrug: { part: "upper" }, bar_shrug: { part: "upper" },
  farmer: { g: "biceps", fn: "grip", part: "flex", joints: [J("wrist", "poigne (isométrique)", "poigne (isométrique)")], iso: true, stress: { back: 1 } },
  // triceps
  dips: { g: "triceps", fn: "press", part: "lat", note: "une poussée au poids du corps : triceps et bas des pecs" },
  dip_machine: { g: "triceps", fn: "press", part: "lat", stress: { shoulder: 1, elbow: 1 } },
  bench_dips: { g: "triceps", fn: "press", part: "lat", stress: { shoulder: 2, elbow: 1 } },
  diamond: { g: "triceps", fn: "press", part: "lat", stress: { wrist: 2, elbow: 2, shoulder: 1 } },
  pushdown: { part: "lat", note: "les chefs latéral et médial, coudes au corps" },
  rope_pushdown: { part: "lat", grip: "neutral", note: "la corde laisse les poignets libres : coudes plus tranquilles" },
  cable_overhead: { fn: "stretch", part: "long", profile: "stretch", joints: [J("elbow", "extension", "flexion")], stress: { elbow: 1, shoulder: 1 }, note: "le chef long du triceps, étiré bras au-dessus de la tête" },
  overhead_ext: { fn: "stretch", part: "long", profile: "stretch", stress: { elbow: 2, shoulder: 1 }, note: "le chef long du triceps, étiré bras au-dessus de la tête" },
  skull: { fn: "stretch", part: "long", profile: "stretch", stress: { elbow: 2, wrist: 1 }, note: "bras inclinés vers la tête : le chef long travaille étiré" },
  kickback: { part: "lat", profile: "short", stress: {}, note: "dur bras tendu : la contraction des triceps" },
  // dos
  pullup: { part: "width", big: true }, assisted_pullup: { part: "width" }, lat_pull: { part: "width", stress: { shoulder: 1, elbow: 1 } },
  chinup: { part: "width", joints: [J("shoulder", "extension", "flexion"), J("elbow", "flexion", "extension")], plane: "sagittal", note: "paumes vers toi : plus de biceps, dorsaux en extension" },
  close_pulldown: { part: "width", grip: "neutral", joints: [J("shoulder", "extension", "flexion"), J("elbow", "flexion", "extension")], plane: "sagittal", note: "prise serrée neutre : le bas des dorsaux, coudes le long du corps" },
  straight_pulldown: { fn: "pullover", part: "width", multi: false, joints: [J("shoulder", "extension", "flexion")], plane: "sagittal", profile: "stretch", stress: { shoulder: 1 }, note: "les dorsaux sans les biceps : bras tendus, le dos tire seul" },
  row: { part: "thick", big: true, note: "l'épaisseur du dos, buste penché : le bas du dos tient la posture" },
  tbar_row: { part: "thick", stress: { back: 2, elbow: 1 } },
  cable_row: { part: "thick", stress: { back: 1, elbow: 1 }, note: "l'épaisseur du dos, assis : le bas du dos travaille moins qu'au rowing barre" },
  machine_row: { part: "thick", profile: "short", stress: { elbow: 1 }, nostab: ["lowerback"], note: "poitrine appuyée : le dos tire, les lombaires se reposent" },
  db_row: { part: "thick", stress: { back: 1, elbow: 1 }, note: "un bras à la fois, appuyé sur le banc : grande amplitude" },
  chest_row: { part: "thick", grip: "neutral", stress: { elbow: 1 }, nostab: ["lowerback"], note: "buste appuyé : le dos tire sans que les lombaires tiennent la posture" },
  inverted_row: { part: "thick", stress: { elbow: 1 } }, band_row: { part: "thick", stress: { elbow: 1 } },
  back_ext: { g: "dos", fn: "lumbar", part: "ext", multi: false, stress: { back: 1 } },
  superman: { g: "dos", fn: "lumbar", part: "ext", multi: false, iso: true, stress: { back: 1 } },
  // biceps
  curl: { part: "long", note: "le biceps entier, paume qui tourne vers le haut" },
  barbell_curl: { part: "long", stress: { elbow: 1, wrist: 2 }, note: "le plus lourd des curls : les deux chefs du biceps" },
  ez_curl: { part: "long", stress: { elbow: 1, wrist: 1 }, note: "barre coudée : les poignets tournent moins" },
  hammer: { fn: "neutral", part: "brach", grip: "neutral", stress: { elbow: 1 }, note: "prise neutre : le brachial et l'avant-bras, sous le biceps" },
  incline_curl: { fn: "stretch", part: "long", profile: "stretch", note: "bras en arrière : le chef long du biceps travaille étiré" },
  concentration: { fn: "short", part: "short", profile: "short", note: "coude calé : la contraction maximale du biceps" },
  spider_curl: { fn: "short", part: "short", profile: "short", note: "bras devant : dur en haut, la contraction du biceps" },
  preacher: { fn: "stretch", part: "short", profile: "stretch", stress: { elbow: 2 }, note: "bras calés devant : dur en bas, sans triche possible" },
  cable_curl: { part: "long", note: "tension continue, de bas en haut" }, band_curl: { part: "long" },
  wrist_curl: { g: "biceps", fn: "grip", part: "flex", joints: [J("wrist", "flexion du poignet", "extension du poignet")], stress: { wrist: 1 } },
  // jambes
  squat: { part: "vasti", big: true, stress: { knee: 2, back: 2, ankle: 1 } },
  front_squat: { part: "vasti", big: true, stress: { knee: 2, back: 1, wrist: 2, ankle: 1 }, note: "barre devant : buste droit, plus de quadriceps et moins de dos" },
  smith_squat: { part: "vasti", stress: { knee: 2, back: 1 } },
  hack_squat: { part: "vasti", stress: { knee: 2 }, note: "dos appuyé : les quadriceps sans charge sur la colonne" },
  leg_press: { part: "vasti", stress: { knee: 1, back: 1 }, note: "les quadriceps sans barre sur le dos" },
  goblet: { part: "vasti", stress: { knee: 1, back: 1 }, note: "charge devant : buste droit, facile à apprendre" },
  kb_goblet: { part: "vasti", stress: { knee: 1, back: 1 } }, air_squat: { part: "vasti", stress: { knee: 1 } },
  jump_squat: { part: "vasti", stress: { knee: 2, ankle: 2 } }, box_jump: { part: "vasti", stress: { knee: 2, ankle: 2 } },
  wall_sit: { part: "vasti", iso: true, stress: { knee: 1 } },
  db_lunge: { part: "vasti" }, walking_lunge: { part: "vasti" }, lunge: { part: "vasti" },
  bulgarian: { part: "vasti", stress: { knee: 1, ankle: 1 }, note: "une jambe à la fois : quadriceps et fessier, bassin à tenir" },
  step_up: { g: "fessiers", fn: "unilateral", part: "long", stress: { knee: 1, ankle: 1 } },
  leg_ext: { part: "rf", note: "isole les quadriceps, droit fémoral compris, que le squat touche peu" },
  adductor: { g: "jambes", fn: "adduction", part: "add", joints: [J("hip", "adduction", "abduction")], plane: "frontal", stress: {} },
  leg_curl: { part: "knee", note: "les ischios côté genou, que le soulevé de terre touche peu" },
  seated_leg_curl: { part: "knee", profile: "stretch", note: "assis, hanche fléchie : les ischios travaillent étirés" },
  nordic: { part: "knee", profile: "stretch", stress: { knee: 1 }, note: "une descente freinée : les ischios en excentrique pur" },
  deadlift: { part: "hip", big: true, joints: [J("hip", "extension", "flexion"), J("knee", "extension", "flexion")], note: "toute la chaîne arrière d'un coup : le mouvement le plus lourd" },
  rdl: { part: "hip", big: true, note: "les ischios et les fessiers étirés, genoux presque tendus" },
  db_rdl: { part: "hip", stress: { back: 1 }, note: "les ischios étirés, haltères près des jambes" },
  good_morning: { part: "hip", stress: { back: 2 } },
  sumo_deadlift: { g: "fessiers", fn: "hinge", part: "long", big: true, joints: [J("hip", "extension", "flexion"), J("knee", "extension", "flexion")], stress: { back: 1, knee: 1 } },
  kb_swing: { g: "fessiers", fn: "hinge", part: "short", stress: { back: 1 }, note: "une extension de hanche explosive" },
  hip_thrust: { part: "short", big: true, note: "les fessiers en contraction maximale, hanche tendue" },
  glute_machine: { part: "short" }, glute_bridge: { part: "short" },
  cable_kickback: { part: "short", joints: [J("hip", "extension", "flexion")] },
  abductor: { g: "fessiers", fn: "abduction", part: "abd", joints: [J("hip", "abduction", "adduction")], plane: "frontal" },
  band_walk: { g: "fessiers", fn: "abduction", part: "abd", joints: [J("hip", "abduction", "adduction")], plane: "frontal", iso: false },
  calf: { part: "gastro", note: "les mollets jambe tendue (gastrocnémien)" }, press_calf: { part: "gastro" }, calf_bw: { part: "gastro" },
  seated_calf: { part: "soleus", note: "genou fléchi : le soléaire, que les mollets debout touchent peu" },
  // abdos
  crunch: { part: "upper" }, cable_crunch: { part: "upper", note: "les abdos avec une vraie charge" },
  hanging_raise: { fn: "hipflex", part: "lower", joints: [J("hip", "flexion", "extension"), J("spine", "flexion du tronc", "extension du tronc")], stress: { shoulder: 1, back: 1 } },
  leg_raise: { fn: "hipflex", part: "lower", joints: [J("hip", "flexion", "extension")], stress: { back: 1 } },
  bicycle: { fn: "rotation", part: "rot", plane: "transversal", joints: [J("spine", "rotation du tronc", "rotation du tronc")] },
  russian_twist: { fn: "rotation", part: "rot", plane: "transversal", joints: [J("spine", "rotation du tronc", "rotation du tronc")], stress: { back: 1 } },
  ab_wheel: { fn: "anti_ext", part: "deep", profile: "stretch", joints: [J("shoulder", "extension", "flexion"), J("spine", "gainage (anti-extension)", "gainage (anti-extension)")], stress: { back: 2, shoulder: 1 } },
  dead_bug: { fn: "anti_ext", part: "deep", joints: [J("spine", "gainage (anti-extension)", "gainage (anti-extension)")] },
  plank: { part: "deep" }, hollow: { part: "deep" },
  side_plank: { fn: "anti_rot", part: "antirot", plane: "frontal", stress: { shoulder: 1 } },
  pallof: { fn: "anti_rot", part: "antirot", plane: "transversal", joints: [J("spine", "gainage (anti-rotation)", "gainage (anti-rotation)")] },
  bird_dog: { g: "dos", fn: "lumbar", part: "hold" },
};
// Muscle de la planche visé par la portion (pour les exceptions dont le muscle principal n'est pas le 1er de la démo)
const PART_MUSCLE = {};
for (const [m, info] of Object.entries(MUSCLE_INFO)) for (const p of info.parts) (PART_MUSCLE[p.k] ||= []).push(m);

// Un exercice de force ? (pas l'étirement, le cardio, la mobilité)
export const isStrength = id => {
  const ex = EXERCISES[id];
  return !!ex && !ex.custom && ex.muscle !== "Mobilité" && ex.muscle !== "Cardio" && !!PATTERN_INFO[patternOf(id)];
};

// Toute la kinésiologie d'un exercice : rôles des muscles, mécanique, stabilité, articulations sollicitées, erreurs
const CACHE = new Map();
export function exerciseInfo(id) {
  if (CACHE.has(id)) return CACHE.get(id);
  const ex = EXERCISES[id];
  if (!ex) return null;
  const pat = patternOf(id), P = PATTERN_INFO[pat];
  if (!P || !isStrength(id)) { const o = { id, strength: false, pattern: pat, mistakes: mistakesOf(id) }; CACHE.set(id, o); return o; }
  const x = X[id] || {}, R = roles(id) || { agonist: [], synergist: [], antagonist: [], stabil: [], how: "" };
  const g = x.g || GROUP_OF[ex.muscle] || null, multi = x.multi ?? P.multi;
  const muscle = R.agonist.find(m => (PART_MUSCLE[x.part] || []).includes(m)) || (PART_MUSCLE[x.part] || [])[0] || R.agonist[0] || null;
  const info = {
    id, strength: true, pattern: pat, g, fn: x.fn || FN_OF[pat], part: x.part || null, muscle,
    agonist: R.agonist, synergist: R.synergist.filter(m => !(x.nostab || []).includes(m)), stabil: R.stabil.filter(m => !(x.nostab || []).includes(m)), antagonist: R.antagonist, how: R.how,
    joints: x.joints || P.joints, plane: x.plane || P.plane, multi, iso: !!(x.iso ?? P.iso),
    profile: x.profile || P.profile, stab: stabOf(ex.equip), equip: ex.equip, grip: x.grip || null,
    stress: x.stress || P.stress, big: !!x.big || (multi && stabOf(ex.equip) === "libre" && ex.type === "load"),
    note: x.note || null, mistakes: mistakesOf(id),
  };
  CACHE.set(id, info);
  return info;
}
// Une partie d'un muscle : { k, name, plain, from, action, best }
export const partOf = (muscle, k) => (MUSCLE_INFO[muscle]?.parts || []).find(p => p.k === k) || null;
// Signature d'un exercice : deux exercices de même pattern, même portion et même profil font doublon
export const signature = id => { const i = exerciseInfo(id); return i?.strength ? `${i.pattern}|${i.part || ""}|${i.profile}` : `x|${id}`; };
// Charge sur une articulation sensible (0 à 2)
export const stressOn = (id, zone) => exerciseInfo(id)?.stress?.[zone] || 0;

/* ---------- Erreurs fréquentes et leur conséquence ---------- */
// Par pattern : [erreur, conséquence] ; quelques exercices ajoutent les leurs
const MISTAKES = {
  squat: [["Genoux qui rentrent vers l'intérieur", "le genou se tord : ligaments et rotule encaissent"], ["Talons qui décollent du sol", "le poids part vers l'avant : genoux chargés, équilibre perdu"], ["Dos qui s'arrondit en bas", "les disques du bas du dos encaissent la charge"]],
  lunge: [["Genou avant qui part vers l'intérieur", "le genou se tord sous la charge"], ["Buste trop penché en avant", "le bas du dos prend le relais des cuisses"], ["Pas trop court", "le genou avant part loin devant les orteils et encaisse plus"]],
  legext: [["Lancer la charge avec de l'élan", "à-coup sur la rotule et son tendon, muscle moins travaillé"], ["Fesses qui décollent du siège", "le bassin bouge : moins de quadriceps, plus de dos"]],
  legcurl: [["Hanches qui se soulèvent", "le bas du dos se cambre et les ischios lâchent le travail"], ["Redescendre trop vite", "tu perds la descente (excentrique), la moitié utile du mouvement"]],
  hinge: [["Dos rond : le plus dangereux", "les disques du bas du dos encaissent toute la charge"], ["Charge qui s'éloigne des jambes", "le levier s'allonge : le bas du dos force bien plus"], ["Se cambrer en haut", "les vertèbres lombaires se pincent au lieu des fessiers qui serrent"]],
  bridge: [["Cambrer le bas du dos au lieu de serrer les fessiers", "les lombaires travaillent, les fessiers non"], ["Pieds trop loin ou trop près", "trop loin, les ischios prennent le relais ; trop près, les quadriceps"]],
  press_h: [["Coudes trop écartés", "l'avant de l'épaule se coince : tendinites assurées à la longue"], ["Fesses qui décollent du banc", "le bas du dos se cambre et la charge devient instable"], ["Barre qui rebondit sur la poitrine", "les côtes encaissent le choc et tu perds le contrôle en bas"]],
  pushup: [["Hanches qui s'affaissent", "le bas du dos se cambre sous le poids du corps"], ["Fesses trop hautes", "les épaules prennent tout, les pecs travaillent moins"], ["Descente incomplète", "les pecs ne s'étirent pas : moins de progrès"]],
  dips: [["Descendre trop bas", "l'avant de l'épaule est étiré sous charge : risque de blessure"], ["Épaules qui remontent vers les oreilles", "les trapèzes compensent et l'épaule perd sa stabilité"]],
  press_v: [["Se cambrer en poussant", "le bas du dos se coince : les lombaires encaissent"], ["Pousser devant soi au lieu de vers le haut", "la charge s'éloigne : épaules et dos forcent plus"]],
  raise: [["Prendre de l'élan avec le buste", "le dos fait le travail, les deltoïdes moins"], ["Monter plus haut que les épaules", "les trapèzes prennent le relais et l'épaule peut se coincer"], ["Hausser les épaules", "les trapèzes volent le travail des deltoïdes"]],
  fly: [["Bras complètement tendus", "les coudes encaissent la tension"], ["Ouvrir trop loin", "l'avant de l'épaule est trop étiré sous charge"]],
  pull_v: [["Se balancer", "l'élan fait le travail, le dos beaucoup moins"], ["Amplitude incomplète", "les dorsaux ne s'étirent pas en haut : moins de progrès"], ["Épaules qui remontent vers les oreilles", "les trapèzes compensent et l'épaule perd sa stabilité"]],
  row: [["Dos qui s'arrondit", "le bas du dos encaisse la charge"], ["Tirer seulement avec les bras", "les biceps fatiguent avant le dos"], ["Se redresser pour tricher", "le buste fait le mouvement : le dos travaille moins"]],
  curl: [["Coudes qui avancent", "les épaules aident : le biceps travaille moins"], ["Balancer le buste", "le bas du dos encaisse l'élan"], ["Redescendre trop vite", "tu perds la descente (excentrique), la phase la plus utile"]],
  tri_ext: [["Coudes qui s'écartent", "les épaules aident et les coudes encaissent plus"], ["Pousser avec le poids du corps", "le buste fait le travail, les triceps moins"]],
  shrug: [["Rouler les épaules", "la rotation pince l'épaule sans rien ajouter au trapèze"], ["Plier les bras", "les biceps tirent : moins de trapèzes"]],
  calf: [["Rebondir en bas", "le tendon d'Achille encaisse l'à-coup, le mollet moins"], ["Amplitude trop courte", "le mollet ne s'étire ni ne se contracte à fond"]],
  crunch: [["Tirer sur la nuque", "les cervicales encaissent"], ["Utiliser l'élan", "les fléchisseurs de hanche font le travail, pas les abdos"]],
  plank: [["Hanches qui tombent", "le bas du dos se cambre"], ["Fesses trop hautes", "les abdos ne travaillent presque plus"], ["Bloquer sa respiration", "la tension monte et tu tiens moins longtemps"]],
  cardio: [["Atterrir sur les talons", "les genoux et le dos encaissent les chocs"], ["Partir trop vite et s'épuiser", "tu finis en mauvaise technique, là où on se blesse"]],
  stretch: [["Forcer jusqu'à la douleur", "le muscle se contracte pour se protéger : l'inverse de l'effet voulu"], ["Faire des à-coups", "le muscle se raidit au lieu de s'assouplir"]],
};
const MISTAKES_EX = {
  deadlift: [["Barre loin des tibias au départ", "le dos tire au lieu des jambes et s'arrondit"]],
  upright_row: [["Coudes au-dessus des épaules", "l'épaule se pince (conflit sous l'acromion)"]],
  skull: [["Coudes qui s'ouvrent", "le coude encaisse au lieu du triceps"]],
  hip_thrust: [["Menton levé, tête en arrière", "le dos se cambre et les fessiers travaillent moins"]],
  leg_press: [["Bas du dos qui décolle en bas", "le bas du dos s'arrondit sous la charge"], ["Genoux verrouillés en haut", "l'articulation encaisse la charge au lieu des quadriceps"]],
  pullover: [["Coudes qui plient et déplient", "les triceps font le travail au lieu du dos"]],
  incline: [["Banc trop incliné", "au-delà de 30-45°, les épaules prennent le relais du haut des pecs"]],
  incline_db: [["Banc trop incliné", "au-delà de 30-45°, les épaules prennent le relais du haut des pecs"]],
};
// Conséquences des erreurs propres à un exercice (consignes de sa démo, moves.js)
const CONSEQ = {
  "Épaules qui avancent": "l'avant de l'épaule prend le relais des pecs",
  "Fesses qui décollent du siège en bas": "le bas du dos s'arrondit sous la charge",
  "Genoux verrouillés en haut": "l'articulation encaisse la charge au lieu des quadriceps",
  "Genoux qui rentrent": "le genou se tord sous la charge",
  "Genoux qui dépassent les orteils": "le genou encaisse plus de pression",
  "Mains appuyées sur les cuisses": "les bras soulagent les cuisses : moins de travail",
  "Bloquer sa respiration": "la tension monte et tu tiens moins longtemps",
  "Plier les hanches": "le buste se casse : les ischios ne freinent plus vraiment",
  "Tomber d'un coup": "les ischios encaissent un à-coup au lieu de freiner",
  "Lâcher la charge d'un coup": "à-coup sur la hanche, muscle moins travaillé",
  "Se pencher en avant": "le buste aide : le muscle travaille moins",
  "Atterrir jambes tendues": "les genoux et le dos encaissent le choc",
  "Redescendre en sautant en arrière": "le tendon d'Achille encaisse un choc inutile",
  "Box trop haute": "tu atterris en boule, genoux mal placés : risque de chute",
};
// Erreurs d'un exercice : [{ err, why }] ; celles de sa démo (moves.js) remplacent celles du pattern
export function mistakesOf(id) {
  const own = (sayOf(id).mistakes || []).map(t => { const [err, ...why] = t.split(" : "); return [err, why.join(" : ") || CONSEQ[err] || ""]; }).filter(([, why]) => why);
  const list = [...(MISTAKES_EX[id] || []), ...(own.length ? own : MISTAKES[patternOf(id)] || MISTAKES.stretch)];
  return list.map(([err, why]) => ({ err, why }));
}

/* ---------- Zones sensibles (gênes retenues par le coach) ---------- */
// Gênes signalées (quiz d'accueil, « retiens que j'ai mal au genou », gêne en séance…) → la zone ; advice.js en tire ses
// conseils, le moteur s'en sert pour choisir les variantes qui la ménagent
export const ZONE_KEYS = ["shoulder", "back", "knee", "wrist", "elbow", "neck", "ankle"];
export const ZONE_NAMES = { shoulder: "l'épaule", elbow: "le coude", wrist: "le poignet", back: "le dos", knee: "le genou", ankle: "la cheville", neck: "la nuque" };
export const ZONE_LABELS = { shoulder: "Épaule", elbow: "Coude", wrist: "Poignet", back: "Dos", knee: "Genou", ankle: "Cheville", neck: "Nuque" };
export const ZONE_RE = { shoulder: /epaule/, back: /\bdos\b|lombaire|lumbago|sciatique/, knee: /genou/, wrist: /poignet/, elbow: /coude/, neck: /nuque|cervical|\bcou\b/, ankle: /cheville|\bpied\b|achille/ };
const HURT = /\bmal\b|douleur|gene|prudence|bless|fragil|sensib|tendin|opere|operation|hernie|entorse|luxation/;
export function sensitiveZones(st = state) {
  const texts = (st.memory || []).map(m => norm(m.text)).filter(t => HURT.test(t));
  return ZONE_KEYS.filter(z => texts.some(t => ZONE_RE[z].test(t)));
}
// Phrase retenue par le coach après une gêne en séance (retrouvée par sensitiveZones, effaçable dans les réglages)
export const ZONE_AT = { shoulder: "à l'épaule", elbow: "au coude", wrist: "au poignet", back: "au dos", knee: "au genou", ankle: "à la cheville", neck: "à la nuque" };
export const zoneMemory = (zone, exName) => `Gêne ${ZONE_AT[zone]} signalée en séance${exName ? ` (${exName})` : ""}`;
// Zone la plus probable d'une gêne sur un exercice : son articulation la plus chargée
export function likelyZone(id) {
  const s = exerciseInfo(id)?.stress || {};
  return Object.entries(s).sort((a, b) => b[1] - a[1])[0]?.[0] || null;
}

/* ---------- Volume et fréquence : séries effectives par muscle ---------- */
// Séries effectives d'une liste d'exercices ({ id, sets }) : 1 par série pour les muscles principaux, ½ pour ceux qui
// aident (comme weeklySets) ; les étirements ne comptent pas
// support : false → le travail direct seulement (muscle principal de l'exercice)
export function effectiveSets(items = [], { support = true } = {}) {
  const out = {};
  for (const it of items) {
    if (!isStrength(it.id)) continue;
    const mus = moveOf(it.id).mus || {}, n = it.sets || 0;
    for (const m of mus.p || []) out[m] = (out[m] || 0) + n;
    if (support) for (const m of mus.s || []) out[m] = (out[m] || 0) + n * 0.5;
  }
  return out;
}
// Une séance « compte » pour un muscle à partir de 1,5 série effective (2 séries directes, ou 3 en soutien)
export const HIT = 1.5;
// Combien de séances ont fait travailler chaque muscle ces 7 derniers jours
export function weekFrequency(sessions = [], now = Date.now()) {
  const out = {};
  for (const s of sessions) {
    if (!(s.date > now - 7 * 864e5 && s.date <= now)) continue;
    const per = {};
    for (const set of s.sets || []) per[set.exId] = (per[set.exId] || 0) + 1;
    const eff = effectiveSets(Object.entries(per).map(([id, sets]) => ({ id, sets })));
    for (const [m, n] of Object.entries(eff)) if (n >= HIT) out[m] = (out[m] || 0) + 1;
  }
  return out;
}
// Muscles principaux suivis pour la fréquence et le volume de la semaine
export const MAIN_MUSCLES = ["pecs", "lats", "delts", "quads", "hams", "glutes"];

/* ---------- Choisir les exercices d'une séance (planner.generateSession, séances du coach et de l'IA) ---------- */
// Les fonctions à couvrir dans chaque groupe, dans l'ordre : 2 exercices pecs = une poussée à plat + une inclinée ou un
// écarté ; dos = un tirage vertical + un horizontal ; jambes = un dominant genou + un dominant hanche ; bras = une
// position étirée + une raccourcie ; épaules = l'avant (développé), le milieu (élévations), l'arrière
export const SLOTS = {
  pecs: [["flat"], ["incline", "fly"], ["fly", "incline"]],
  dos: [["vertical"], ["horizontal"], ["pullover", "lumbar"]],
  epaules: [["press"], ["lateral"], ["rear"], ["front", "shrug"]],
  biceps: [["stretch"], ["short"], ["neutral"], ["grip"]],
  triceps: [["stretch"], ["short"], ["press"]],
  jambes: [["knee"], ["hip", "hams"], ["hams", "hip"], ["calf"]],
  fessiers: [["thrust"], ["hinge", "unilateral"], ["abduction"]],
  abdos: [["flexion", "hipflex"], ["anti_ext", "anti_rot"], ["rotation", "anti_rot"]],
};
// À mi-course (curl, extension classique) : couvre à moitié une position étirée ou raccourcie
const PARTIAL = { stretch: ["mid"], short: ["mid"], neutral: ["mid"] };
// Muscles d'un exercice pas remis : celui du moins récupéré de ses muscles principaux (recovery.js)
const readyOf = (id, rec) => { const p = (moveOf(id).mus?.p || []).filter(m => rec?.[m]); return p.length ? Math.min(...p.map(m => rec[m].ready)) : 1; };

// Score d'un candidat, avec les raisons (pour l'explication) ; null : exclu
// ctx : { g, picked (ids de la séance), goal, rec, low (muscles en retard), zones, force (doublon permis du mouvement principal) }
export function scoreExercise(id, ctx) {
  const i = exerciseInfo(id);
  if (!i?.strength) return null;
  const { g = i.g, picked = [], goal = "muscle", rec = null, low = [], zones = [] } = ctx;
  if (picked.includes(id)) return null;
  const mine = picked.map(exerciseInfo).filter(x => x?.strength && x.g === g);
  const sig = signature(id), dup = picked.some(x => signature(x) === sig);
  const mainDup = goal === "force" && mine.length === 1 && mine[0].fn === i.fn && mine[0].big && i.big;
  if (dup && !mainDup) return null;
  let score = 0;
  const why = [];
  // couvrir les fonctions du groupe
  const slots = SLOTS[g] || [];
  // chaque exercice déjà choisi remplit une seule case, dans l'ordre
  const done = new Set(mine.map(x => x.fn)), used = mine.map(() => false);
  const open = slots.filter(sl => { const j = mine.findIndex((x, k) => !used[k] && sl.includes(x.fn)); if (j >= 0) { used[j] = true; return false; } return true; });
  if (open[0]?.includes(i.fn)) { score += 6; why.push("fn"); }
  else if (open.some(sl => sl.includes(i.fn))) score += 3;
  else if (open[0]?.some(f => PARTIAL[f]?.includes(i.fn))) score += 3;
  if (done.has(i.fn)) score -= mainDup ? 1 : 4;
  // polyarticulaires et charges libres en tête du groupe
  if (!mine.length) score += (i.multi ? 2 : 0) + (i.stab === "libre" ? 1 : 0);
  // objectif
  if (goal === "force") { if (!mine.length && i.big) score += 3; if (!i.multi) score -= 1; }
  if (goal === "muscle" && mine.length && !mine.some(x => x.profile === i.profile)) { score += 1.5; why.push("profile"); }
  if (goal === "seche") { if (i.multi) score += 1; if (i.stab === "cable" || i.stab === "guide") score += 0.5; }
  if (goal === "forme") { if (i.multi) score += 1; if (i.stab !== "libre") score += 0.5; }
  // récupération : un muscle pas remis, un stabilisateur fatigué (bas du dos avant un rowing barre)
  if (rec) {
    if (readyOf(id, rec) < 0.5) { score -= 3; why.push("tired"); }
    if (i.stabil.some(m => rec[m] && rec[m].ready < 0.5)) score -= 2;
  }
  // muscles en retard ces dernières semaines (balance.js)
  if (i.agonist.some(m => low.includes(m))) { score += 1.5; why.push("low"); }
  // zones sensibles : la variante qui les ménage
  for (const z of zones) { const st = i.stress?.[z] || 0; if (st >= 2) { score -= 6; why.push(`zone:${z}`); } else if (st === 1) score -= 1.5; }
  return { id, score, why };
}

// Choisit `count` exercices pour des groupes (planner.GROUPS) : pools = { groupe: [ids candidats, dans l'ordre de la
// bibliothèque] } ; tour par tour, chaque groupe prend son meilleur candidat ; la variété ne départage que les égalités.
// → { ids (dans l'ordre de la séance), why : { id: raisons } } ; « spare:zone:autre » : choisi pour ménager une zone
export function chooseExercises(pools, { count, goal = "muscle", rec = null, low = [], zones = [], rand = Math.random } = {}) {
  const keys = Object.keys(pools), picked = [], why = {};
  const best = (g, zs) => pools[g].map((id, k) => {
    const s = scoreExercise(id, { g, picked, goal, rec, low, zones: zs });
    return s && { ...s, score: s.score - k * 0.01 + rand() * 0.004 }; // l'ordre de la bibliothèque, puis le hasard
  }).filter(Boolean).sort((a, b) => b.score - a.score)[0];
  for (let round = 0; picked.length < count && round < 8; round++) {
    let any = false;
    for (const g of keys) {
      if (picked.length >= count) break;
      const b = best(g, zones);
      if (!b) continue;
      const reasons = [...b.why];
      if (zones.length) {
        // la variante qui ménage la zone remplace sa jumelle plus risquée (même fonction)
        const free = best(g, []), z = free && free.id !== b.id && exerciseInfo(free.id).fn === exerciseInfo(b.id).fn
          && zones.find(z => (exerciseInfo(free.id)?.stress?.[z] || 0) >= 2);
        if (z) reasons.push(`spare:${z}:${free.id}`);
      }
      picked.push(b.id); why[b.id] = reasons; any = true;
    }
    if (!any) break;
  }
  return { ids: orderExercises(picked), why };
}

// L'ordre de la séance : gros mouvements libres d'abord, puis les autres polyarticulaires, les isolations, le gainage et
// les abdos à la fin (on n'épuise jamais un muscle qui aide avant le mouvement où il aide) ; le reste garde son ordre
export const orderRank = id => {
  const i = exerciseInfo(id);
  if (!i?.strength) return 5;
  if (i.g === "abdos") return 4;
  return i.big ? 0 : i.multi ? 1 : i.iso ? 3 : 2;
};
export function orderExercises(ids) {
  const rank = orderRank;
  return ids.map((id, k) => [id, rank(id), k]).sort((a, b) => a[1] - b[1] || a[2] - b[2]).map(x => x[0]);
}

// La règle commune aux IA du coach (ai.js, brain.js, fonction « coach » sur Supabase) : choisir comme le moteur local,
// et le dire en une phrase
export const AI_RULE = "Quand tu choisis, remplaces ou retires un exercice, justifie-le en une phrase par la fonction du muscle (action articulaire, plan, position) et respecte les zones sensibles.";

// Pourquoi cet exercice, en une phrase : « Développé incliné : vise le haut des pecs, que le couché touche peu. »
export function roleSentence(id) {
  const i = exerciseInfo(id);
  if (!i?.strength) return "";
  if (i.note) return i.note;
  const part = partOf(i.muscle, i.part);
  return part ? `vise ${part.plain} (${partLabel(part)})` : "";
}
// Le nom savant d'une portion, pour la parenthèse : « Gainage (transverse) » → « transverse »
export const partLabel = part => { const nm = part.name.toLowerCase(); return nm.match(/\(([^)]+)\)/)?.[1] || nm; };
// Ce qu'un remplaçant garde : « mêmes pectoraux »
export function keepsText(id, other) {
  const a = exerciseInfo(id), b = other ? exerciseInfo(other) : null;
  const m = a?.agonist.find(x => !b || b.agonist.includes(x)) || a?.muscle;
  const plain = MUSCLE_INFO[m]?.plain || "";
  return plain.replace(/^les /, "mêmes ").replace(/^(le |la |l')/, "même ");
}
// Comment un remplaçant ménage une zone, d'après sa mécanique comparée à celle de l'autre
export function spareHow(id, other, zone) {
  const a = exerciseInfo(id), b = exerciseInfo(other) || {}, where = ZONE_NAMES[zone] || "l'articulation";
  if (a.stab === "guide" && b.stab !== "guide") return `trajectoire guidée qui ménage ${where}`;
  if (a.grip === "neutral" && b.grip !== "neutral") return `prise neutre qui ménage ${where}`;
  if (!a.multi && b.multi) return `isolation : ${where} travaille moins`;
  if (a.plane !== b.plane) return `autre plan, moins de contrainte sur ${where}`;
  if (a.stab === "cable" && b.stab === "libre") return `tension douce, moins de contrainte sur ${where}`;
  return `moins de contrainte sur ${where}`;
}
// Pourquoi cet exercice, en une phrase, pour tous les programmes : la raison du choix (séance générée, adaptée), sinon
// son rôle (« Développé couché : vise le milieu et le bas des pecs (faisceau sterno-costal). »)
export const bioOf = (id, whyBio = null) => whyBio || whyPick(id);
// La même phrase, dite par le coach juste après le nom de l'exercice : sans le nom répété ni les parenthèses
export function bioSpoken(text, name = "") {
  let s = String(text || "").trim();
  if (name && s.startsWith(`${name} : `)) s = s.slice(name.length + 3);
  s = s.replace(/\s*\([^)]*\)/g, "").replace(/\s+([,.])/g, "$1").split(/(?<=\.)\s/)[0].trim();
  return s ? s.charAt(0).toUpperCase() + s.slice(1) : "";
}
// Les fonctions d'un groupe, en mots simples (« Pourquoi ? » : ce que la séance couvre)
export const GROUP_NAME = { pecs: "les pecs", dos: "le dos", epaules: "les épaules", biceps: "les biceps", triceps: "les triceps", jambes: "les jambes", fessiers: "les fessiers", abdos: "les abdos" };
export const FN_NAME = {
  "pecs|flat": "poussée à plat", "pecs|incline": "poussée inclinée (haut des pecs)", "pecs|fly": "écarté (pecs étirés)",
  "dos|vertical": "tirage vertical (largeur)", "dos|horizontal": "tirage horizontal (épaisseur)", "dos|pullover": "bras tendus (grand dorsal seul)", "dos|lumbar": "extension du dos (lombaires)",
  "epaules|press": "développé au-dessus de la tête", "epaules|lateral": "élévation sur le côté (largeur)", "epaules|front": "élévation devant", "epaules|rear": "arrière d'épaule (posture)", "epaules|shrug": "haussement (trapèzes)",
  "biceps|mid": "flexion du coude classique", "biceps|stretch": "biceps étiré (bras en arrière)", "biceps|short": "biceps contracté au maximum", "biceps|neutral": "prise neutre (le muscle sous le biceps)", "biceps|grip": "avant-bras et poigne",
  "triceps|press": "poussée bras serrés", "triceps|stretch": "triceps étiré (bras au-dessus de la tête)", "triceps|short": "extension bras le long du corps",
  "jambes|knee": "flexion de genou (cuisses)", "jambes|hip": "charnière de hanche (arrière des cuisses)", "jambes|hams": "flexion du genou (ischios)", "jambes|calf": "mollets", "jambes|adduction": "adducteurs",
  "fessiers|thrust": "poussée de hanche", "fessiers|hinge": "charnière de hanche", "fessiers|abduction": "cuisse vers l'extérieur (moyen fessier)", "fessiers|unilateral": "sur une jambe",
  "abdos|anti_ext": "gainage (le dos ne se cambre pas)", "abdos|anti_rot": "résister à la torsion", "abdos|hipflex": "relevés de jambes", "abdos|flexion": "enroulement du buste", "abdos|rotation": "rotation du buste",
};
export const fnName = id => { const i = exerciseInfo(id); return i?.strength ? FN_NAME[`${i.g}|${i.fn}`] || "" : ""; };
// Pourquoi à cette place dans la séance (orderExercises)
export function orderReason(id) {
  const i = exerciseInfo(id);
  if (!i?.strength) return "";
  if (i.g === "abdos") return "à la fin, pour garder le gainage frais pendant les gros mouvements";
  if (i.big) return "en tête, quand tu es frais, car c'est le plus lourd";
  if (i.multi) return "après les gros mouvements, car plusieurs articulations travaillent encore";
  if (i.iso) return "après les mouvements où ce muscle aide, pour ne pas l'épuiser avant";
  return "au milieu de la séance";
}
export function whyPick(id, why = []) {
  const name = EXERCISES[id]?.name || id, role = roleSentence(id);
  const spare = why.find(r => r.startsWith("spare:"));
  if (spare) {
    const [, z, other] = spare.split(":");
    return `${ZONE_LABELS[z]} sensible : ${name} plutôt que ${EXERCISES[other]?.name || other}, ${keepsText(id, other)}, ${spareHow(id, other, z)}.`;
  }
  if (why.includes("low")) return `${name} : ${role}, un muscle en retard ces dernières semaines.`;
  return role ? `${name} : ${role}.` : "";
}

/* ---------- Semaine : superséries, techniques, intensité ---------- */
// Superséries agoniste / antagoniste (temps court) : deux exercices dont l'un étire ce que l'autre contracte (curl +
// extension triceps, développé + tirage), tirés des rôles de biomech.js ; jamais les programmes célèbres ni les charges
// imposées. → la liste avec ss = « A », « B »… sur les paires
export function antagonistPairs(items = []) {
  const out = items.map(e => ({ ...e })), used = new Set(out.map((e, i) => (e.ss || e.fixed || e.scheme ? i : -1)).filter(i => i >= 0));
  const info = out.map(e => exerciseInfo(e.id));
  // deux exercices opposés : le muscle visé par l'un est l'antagoniste de l'autre (les deux sens valent mieux), de même
  // gabarit (deux polyarticulaires, ou deux isolations)
  const fit = (a, b) => {
    if (!a?.strength || !b?.strength || a.iso || b.iso || a.g === b.g) return 0;
    const ab = b.antagonist.includes(a.muscle), ba = a.antagonist.includes(b.muscle);
    return ab || ba ? (ab && ba ? 2 : 1) + (a.multi === b.multi ? 0.5 : 0) : 0;
  };
  let letter = 0;
  for (let i = 0; i < out.length; i++) {
    if (used.has(i)) continue;
    let best = -1, score = 0;
    for (let j = i + 1; j < out.length; j++) if (!used.has(j)) { const f = fit(info[i], info[j]); if (f > score) { score = f; best = j; } }
    if (best < 0) continue;
    const tag = String.fromCharCode(65 + letter++);
    out[i].ss = out[best].ss = tag; used.add(i); used.add(best);
    // l'antagoniste juste après son partenaire
    if (best !== i + 1) {
      const [x] = out.splice(best, 1), [y] = info.splice(best, 1);
      out.splice(i + 1, 0, x); info.splice(i + 1, 0, y);
      const moved = new Set([...used].map(k => (k > i && k < best ? k + 1 : k === best ? i + 1 : k)));
      used.clear(); moved.forEach(k => used.add(k));
    }
  }
  return out;
}
// Techniques d'intensité (rest-pause, séries dégressives, tempo) : intermédiaire et avancé seulement, sur une isolation
// ou une machine, jamais sur un gros mouvement → { k, name, text } ou null
export const TECHNIQUES = {
  rest_pause: { name: "Rest-pause", text: "Dernière série : à 1 rep de l'échec, 15 secondes de pause, puis encore 2 ou 3 reps." },
  drop: { name: "Série dégressive", text: "Dernière série : à 1 rep de l'échec, enlève 20 à 30 % de la charge et continue sans repos." },
  tempo: { name: "Tempo lent", text: "Descends en 3 à 4 secondes : plus de travail à charge égale, et une technique plus propre." },
};
export function techniqueFor(id, experience = state.profile?.experience) {
  const i = exerciseInfo(id);
  if (!i?.strength || experience === "debutant" || !experience) return null;
  if (i.big || i.multi && i.stab === "libre") return null;
  const k = i.stab === "guide" || i.stab === "cable" ? (i.profile === "short" ? "drop" : "rest_pause") : "tempo";
  return { k, ...TECHNIQUES[k] };
}
// Charge bloquée (pas plus lourd à la maison) : progresser autrement, et le dire
export const BLOCKED_TIP = "Pas de charge plus lourde ici : progresse par le tempo (3 secondes à la descente), une pause d'une seconde en étirement, plus d'amplitude ou moins de repos.";
// La charge vérifiée avec le 1RM estimé (sans remplacer le ressenti) : % du 1RM, zone, cohérence avec les reps visées
export function intensityCheck(weight, best, reps) {
  if (!(weight > 0 && best > 0)) return null;
  const pct = Math.round((weight / best) * 100), zone = intensityZone(pct), want = repsZone(reps || 8);
  // le maximum possible de reps à cette charge (Epley inversé) : au-delà, la charge est trop lourde pour l'objectif
  const maxReps = Math.max(1, Math.floor(30 * (best / weight - 1)));
  const ok = !reps || reps <= maxReps;
  return { pct, zone, maxReps, ok,
    text: `${String(weight).replace(".", ",")} kg ≈ ${pct} % de ton 1RM estimé (${Math.round(best)} kg) : zone ${INTENSITY[zone]?.name.toLowerCase() || "légère"}${reps ? (ok ? `, cohérent avec ${reps} reps` : `, lourd pour ${reps} reps : ton ressenti décidera`) : ""}.`,
    want };
}

/* ---------- En séance : remplacer, ménager, alléger (engine.js, live.js) ---------- */
// Matériel utilisable selon le profil (salle : tout)
export const EQUIP_ALLOWED = { gym: null, db: ["db", "bw", "band", "kb"], home: ["bw", "band"] };
const STAB_NAME = { libre: "libre", cable: "à la poulie", guide: "guidé", corps: "au poids du corps" };
const stabName = id => (EXERCISES[id]?.equip === "band" ? "à l'élastique" : STAB_NAME[exerciseInfo(id).stab]);
// Le plan du mouvement en mots simples
export const PLANE_PLAIN = { sagittal: "mouvement d'avant en arrière", frontal: "mouvement sur le côté", transversal: "mouvement à l'horizontale" };
// Ce qu'un remplaçant garde de l'exercice d'origine, et ce qu'il change
export function keepsLine(id, from) {
  const a = exerciseInfo(id), b = exerciseInfo(from);
  if (!a?.strength || !b?.strength) return "";
  const out = [];
  if (a.part && a.part === b.part && a.muscle === b.muscle) out.push(partOf(a.muscle, a.part)?.plain || "");
  else out.push(keepsText(id, from));
  if (a.fn === b.fn) out.push("même fonction");
  return out.filter(Boolean).join(", ");
}
export function changesText(id, from) {
  const a = exerciseInfo(id), b = exerciseInfo(from);
  if (!a?.strength || !b?.strength) return "";
  const out = [];
  if (a.stab !== b.stab || stabName(id) !== stabName(from)) out.push(stabName(id));
  if (a.grip === "neutral" && b.grip !== "neutral") out.push("prise neutre");
  if (a.multi !== b.multi) out.push(a.multi ? "plusieurs articulations" : "une seule articulation");
  if (a.part !== b.part && partOf(a.muscle, a.part)) out.push(`vise ${partOf(a.muscle, a.part).plain}`);
  if (a.profile !== b.profile) out.push(PROFILES[a.profile].name.toLowerCase());
  if (a.plane !== b.plane) out.push(PLANE_PLAIN[a.plane]);
  return out.join(", ");
}
// Une phrase pour la feuille de remplacement : ce que l'alternative garde, et ce qu'elle change
export function swapWhy(id, from) {
  const keeps = keepsLine(id, from), changes = changesText(id, from);
  return keeps ? `Remplace ${EXERCISES[from]?.name || ""} : ${keeps}${changes ? ` ; ${changes}` : ""}.` : "";
}
// Alternatives d'un exercice, classées : même fonction et même portion (3) > même pattern (2) > même muscle (1) ; sans
// celles déjà dans la séance ; avec une zone à ménager, seulement celles qui la chargent moins
export function rankAlternatives(id, { exclude = [], allowed = null, zone = null } = {}) {
  const a = exerciseInfo(id);
  if (!a?.strength) return [];
  const out = [];
  for (const k of Object.keys(EXERCISES)) {
    if (k === id || exclude.includes(k) || !isStrength(k) || (allowed && !allowed.includes(EXERCISES[k].equip))) continue;
    const b = exerciseInfo(k);
    const tier = b.fn === a.fn && b.part === a.part && b.muscle === a.muscle ? 3 : b.pattern === a.pattern && b.agonist.some(m => a.agonist.includes(m)) ? 2 : b.muscle === a.muscle ? 1 : 0;
    if (!tier) continue;
    let score = tier * 10;
    if (zone) {
      const sa = a.stress?.[zone] || 0, sb = b.stress?.[zone] || 0;
      if (sb >= 2 || sb > sa || (sb === sa && sa > 0 && b.stab === a.stab && b.grip === a.grip)) continue;
      score += (sa - sb) * 3 + (b.stab === "guide" ? 1.5 : b.stab === "cable" ? 1 : 0) + (b.grip === "neutral" ? 1 : 0);
    }
    out.push({ id: k, tier, keeps: keepsLine(k, id), changes: changesText(k, id), score });
  }
  return out.sort((x, y) => y.score - x.score);
}
// Le remplaçant après une gêne : garde l'agoniste (et la fonction si possible), épargne la zone ; null si rien n'est sûr
export function spareAlternative(id, zone, opts = {}) {
  const r = rankAlternatives(id, { ...opts, zone })[0];
  if (!r) return null;
  return { id: r.id, why: `Gêne ${ZONE_AT[zone] || ""} : ${EXERCISES[r.id].name}, ${keepsText(r.id, id)}, ${spareHow(r.id, id, zone)}.` };
}
// Un muscle qui aide (stabilisateur, synergiste) pas remis : la variante où il n'a plus ce rôle
const TIRED = { lowerback: ["Bas du dos pas remis", "le dos n'a plus à tenir ta posture"], abs: ["Abdos pas remis", "plus besoin de gainer debout"],
  forearms: ["Avant-bras pas remis", "la poigne se repose"], delts: ["Épaules pas remises", "sans les solliciter"], glutes: ["Fessiers pas remis", "sans les solliciter"],
  hams: ["Ischios pas remis", "sans les solliciter"], traps: ["Trapèzes pas remis", "sans les solliciter"], biceps: ["Biceps pas remis", "sans les solliciter"], triceps: ["Triceps pas remis", "sans les solliciter"] };
export function stabilizerSwap(id, rec, { allowed = null, exclude = [] } = {}) {
  const a = exerciseInfo(id);
  if (!a?.strength || !rec) return null;
  const m = [...a.stabil, ...a.synergist].find(x => !a.agonist.includes(x) && rec[x] && rec[x].ready < 0.5 && TIRED[x]);
  if (!m) return null;
  const alt = rankAlternatives(id, { exclude, allowed }).find(x => {
    const b = exerciseInfo(x.id);
    return x.tier === 3 && ![...b.stabil, ...b.synergist, ...b.agonist].includes(m) && readyOf(x.id, rec) >= 0.5;
  });
  return alt ? { id: alt.id, muscle: m, why: `${TIRED[m][0]} : ${EXERCISES[alt.id].name}, ${TIRED[m][1]}.` } : null;
}
// Forme du jour basse : la variante guidée et stable d'un exercice secondaire (mêmes muscles, moins d'équilibre)
export function guidedVariant(id, { allowed = null, exclude = [] } = {}) {
  const a = exerciseInfo(id);
  if (!a?.strength || a.stab !== "libre") return null;
  const alt = rankAlternatives(id, { exclude, allowed }).find(x => x.tier === 3 && ["guide", "cable"].includes(exerciseInfo(x.id).stab));
  return alt ? { id: alt.id, why: `Forme basse : ${EXERCISES[alt.id].name}, ${keepsText(alt.id, id)}, trajectoire ${exerciseInfo(alt.id).stab === "guide" ? "guidée" : stabName(alt.id)} et stable.` } : null;
}
// Mobilité à ajouter à l'échauffement pour une zone sensible
export const ZONE_WARMUP = { shoulder: ["band_ext_rot", "wall_slide"], back: ["cat_cow", "bird_dog"], knee: ["tke", "ankle_rock"], wrist: ["wrist_circles"],
  elbow: ["forearm_stretch"], neck: ["chin_tuck"], ankle: ["ankle_rock"] };

/* ---------- Pour l'affichage : textes prêts ---------- */
export const planeName = k => PLANES[k]?.name || "";
// L'action d'une articulation en mots : « flexion du coude », « rétraction des omoplates »
const OF = { shoulder: "de l'épaule", elbow: "du coude", wrist: "du poignet", scap: "des omoplates", hip: "de la hanche", knee: "du genou", ankle: "de la cheville", spine: "" };
export const jointText = (j, phase = "con") => { const a = j[phase]; return /tronc|poignet|omoplates|gainage|poigne/.test(a) ? a : `${a} ${OF[j.joint] || ""}`.trim(); };
// Le nom de tous les jours de la portion visée par un exercice : « le haut des pecs »
export function targetPlain(id) {
  const i = exerciseInfo(id);
  if (!i?.strength) return "";
  return partOf(i.muscle, i.part)?.plain || MUSCLE_INFO[i.muscle]?.plain || "";
}
// Équipement en mots
export const equipName = id => EQUIP[EXERCISES[id]?.equip] || "";
// Pour moves.js / démos : les muscles de la démo d'un exercice (principal, secondaire)
export const demoMuscles = id => moveOf(id).mus || {};
