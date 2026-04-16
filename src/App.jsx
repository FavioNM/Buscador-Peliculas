import { useState, useEffect } from "react";
import "./App.css";

// Firebase
import { auth, db } from "./firebase";
import {
  signInWithEmailAndPassword,
  createUserWithEmailAndPassword,
  onAuthStateChanged,
  signOut
} from "firebase/auth";

import {
  doc, setDoc, getDoc, updateDoc,
  collection, getDocs, query, orderBy, limit,
  deleteDoc
} from "firebase/firestore";

// Este el token para acceder 
const TMDB_TOKEN = "eyJhbGciOiJIUzI1NiJ9.eyJhdWQiOiJhNTk5ZDZmYTA3ZDYxOTc5OTVmNWVhNjNiY2ZkNDdkZiIsIm5iZiI6MTc3NTU5MzIzNi42MTIsInN1YiI6IjY5ZDU2NzE0N2Y5NWM4NGI4NGY2NWYyYyIsInNjb3BlcyI6WyJhcGlfcmVhZCJdLCJ2ZXJzaW9uIjoxfQ.Doe861asTT7jflAspNwT_dxZgOtKS8xBSQl57ykiQ9o";
const TMDB_HEADERS = {
  Authorization: `Bearer ${TMDB_TOKEN}`,
  "Content-Type": "application/json"
};

async function buscarProveedoresTMDB(titulo, anio) {
  try {
    // 1) Buscar la película en TMDB por título
    const yearParam = anio ? `&year=${anio}` : "";
    const searchRes = await fetch(
      `https://api.themoviedb.org/3/search/movie?query=${encodeURIComponent(titulo)}${yearParam}&language=es-MX`,
      { headers: TMDB_HEADERS }
    );
    const searchData = await searchRes.json();

    if (!searchData.results?.length) return null;

    const movieId = searchData.results[0].id;

    // 2) Pedir proveedores con ese ID
    const provRes = await fetch(
      `https://api.themoviedb.org/3/movie/${movieId}/watch/providers`,
      { headers: TMDB_HEADERS }
    );
    const provData = await provRes.json();

    // Intentar región MX primero, luego US como fallback
    return provData.results?.MX || provData.results?.US || null;
  } catch (err) {
    console.error("Error TMDB:", err);
    return null;
  }
}

const OMDB_API_KEY = "c1d61990";

function esPosterValido(url) {
  return Boolean(
    url &&
    typeof url === "string" &&
    url !== "N/A" &&
    /^https?:\/\//i.test(url.trim())
  );
}

async function obtenerPosterOMDB(imdbId) {
  try {
    const res = await fetch(
      `https://www.omdbapi.com/?apikey=${OMDB_API_KEY}&i=${encodeURIComponent(imdbId)}`
    );
    const data = await res.json();
    if (data?.Response === "False" || !esPosterValido(data?.Poster)) return null;
    return data.Poster.trim();
  } catch (err) {
    console.error("Error OMDB poster:", err);
    return null;
  }
}


// API de Traducción (Google Translate)
async function traducirTexto(texto) {
  if (!texto || texto === "N/A") return texto;
  try {
    const res = await fetch(`https://translate.googleapis.com/translate_a/single?client=gtx&sl=en&tl=es&dt=t&q=${encodeURIComponent(texto)}`);
    const data = await res.json();
    if (data && data[0]) {
      return data[0].map(item => item[0]).join('');
    }
  } catch (error) {
    console.error("Error en la API de Traducción:", error);
  }
  return texto;
}

export default function App() {

  const [texto, setTexto] = useState("");
  const [resultados, setResultados] = useState([]);
  const [cargando, setCargando] = useState(false);
  const [detalle, setDetalle] = useState(null);
  const [sinResultados, setSinResultados] = useState(false);

  const [user, setUser] = useState(null);

  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");

  const [miCalificacion, setMiCalificacion] = useState("");
  const [calificacionGuardada, setCalificacionGuardada] = useState(null);
  const [cargandoCalificacion, setCargandoCalificacion] = useState(false);

  const [topPeliculas, setTopPeliculas] = useState([]);
  const [misPeliculas, setMisPeliculas] = useState([]);

  // Nuevos estados para proveedores 
  const [proveedores, setProveedores] = useState(null);
  const [cargandoProveedores, setCargandoProveedores] = useState(false);

  // Estados para la api de chistes 

  const [comentario, setComentario] = useState(null);
  const [cargandoComentario, setCargandoComentario] = useState(false);

  useEffect(() => {
    onAuthStateChanged(auth, (u) => {
      setUser(u);
      if (u) obtenerMisCalificaciones(u.uid);
    });

    obtenerTopPeliculas();
  }, []);

  async function registrar() {
    try {
      await createUserWithEmailAndPassword(auth, email, password);
      alert("Usuario registrado");
    } catch (error) {
      alert(error.message);
    }
  }

  async function iniciarSesion() {
    try {
      await signInWithEmailAndPassword(auth, email, password);
      alert("Bienvenido");
    } catch (error) {
      alert(error.message);
    }
  }

  function cerrarSesion() {
    signOut(auth);
    setMisPeliculas([]);
  }

  async function buscar() {
    if (texto === "") return alert("Escribe algo");

    setCargando(true);
    setResultados([]);
    setSinResultados(false);

    const res = await fetch("https://www.omdbapi.com/?apikey=" + OMDB_API_KEY + "&s=" + texto);
    const data = await res.json();

    setCargando(false);

    if (data.Response === "False") {
      setSinResultados(true);
      return;
    }

    setResultados(data.Search);
  }

  async function verDetalle(pelicula) {
    const res = await fetch(
      "https://www.omdbapi.com/?apikey=" + OMDB_API_KEY + "&i=" + pelicula.imdbID + "&plot=full"
    );


    // Api chistes
    const data = await res.json();

    // API de Traducción
    if (data.Plot && data.Plot !== "N/A") {
      data.Plot = await traducirTexto(data.Plot);
    }

    setDetalle(data);
    setComentario(null);

    await obtenerComentarioDesdeTMDB(
      data.Title,
      data.Year?.slice(0, 4)
    );
    // Limpiar proveedores anteriores y buscar los nuevos
    setProveedores(null);
    setCargandoProveedores(true);
    const prov = await buscarProveedoresTMDB(data.Title, data.Year?.slice(0, 4));
    setProveedores(prov);
    setCargandoProveedores(false);

    if (user) {
      const ref = doc(db, "usuarios", user.uid, "calificaciones", pelicula.imdbID);
      setCargandoCalificacion(true);
      const snap = await getDoc(ref);
      setCargandoCalificacion(false);

      if (snap.exists()) {
        setCalificacionGuardada(snap.data().calificacion);
      } else {
        setCalificacionGuardada(null);
      }
    }
  }

  function cerrarModal() {
    setDetalle(null);
    setMiCalificacion("");
    setCalificacionGuardada(null);
    setProveedores(null);
  }

  async function guardarCalificacion() {
    if (!user) return alert("Inicia sesión");
    if (!miCalificacion) return alert("Pon calificación");

    const cal = Number(miCalificacion);
    if (cal < 1 || cal > 10) return alert("Debe ser entre 1 y 10");

    try {
      const userRef = doc(db, "usuarios", user.uid, "calificaciones", detalle.imdbID);
      const userSnap = await getDoc(userRef);

      let calAnterior = null;
      if (userSnap.exists()) calAnterior = userSnap.data().calificacion;

      await setDoc(userRef, {
        id: detalle.imdbID,
        titulo: detalle.Title,
        poster: detalle.Poster,
        calificacion: cal,
        fecha: new Date()
      });

      const peliRef = doc(db, "peliculas", detalle.imdbID);
      const peliSnap = await getDoc(peliRef);
      const posterDoc = esPosterValido(detalle.Poster) ? detalle.Poster : null;

      if (peliSnap.exists()) {
        const d = peliSnap.data();

        if (calAnterior !== null) {
          const nuevaSuma = d.sumaCalificaciones + (cal - calAnterior);
          const promedio = nuevaSuma / d.totalCalificaciones;
          await updateDoc(peliRef, {
            sumaCalificaciones: nuevaSuma,
            promedio,
            ...(posterDoc ? { poster: posterDoc } : {})
          });
        } else {
          const nuevaSuma = d.sumaCalificaciones + cal;
          const nuevoTotal = d.totalCalificaciones + 1;
          const promedio = nuevaSuma / nuevoTotal;
          await updateDoc(peliRef, {
            sumaCalificaciones: nuevaSuma,
            totalCalificaciones: nuevoTotal,
            promedio,
            ...(posterDoc ? { poster: posterDoc } : {})
          });
        }
      } else {
        await setDoc(peliRef, {
          titulo: detalle.Title,
          totalCalificaciones: 1,
          sumaCalificaciones: cal,
          promedio: cal,
          ...(posterDoc ? { poster: posterDoc } : {})
        });
      }

      alert("Guardado");
      obtenerTopPeliculas();
      obtenerMisCalificaciones(user.uid);

    } catch (e) {
      console.error(e);
      alert("Error");
    }
  }

  async function eliminarCalificacion(peliId) {
    try {
      const userRef = doc(db, "usuarios", user.uid, "calificaciones", peliId);
      const peliRef = doc(db, "peliculas", peliId);

      const peliSnap = await getDoc(peliRef);
      const userSnap = await getDoc(userRef);

      if (!peliSnap.exists() || !userSnap.exists()) return;

      const d = peliSnap.data();
      const cal = userSnap.data().calificacion;

      const nuevaSuma = d.sumaCalificaciones - cal;
      const nuevoTotal = d.totalCalificaciones - 1;

      if (nuevoTotal <= 0) {
        await updateDoc(peliRef, { sumaCalificaciones: 0, totalCalificaciones: 0, promedio: 0 });
      } else {
        await updateDoc(peliRef, {
          sumaCalificaciones: nuevaSuma,
          totalCalificaciones: nuevoTotal,
          promedio: nuevaSuma / nuevoTotal
        });
      }

      await deleteDoc(userRef);
      obtenerTopPeliculas();
      obtenerMisCalificaciones(user.uid);
      alert("Eliminado");

    } catch (e) {
      console.error(e);
      alert("Error al eliminar");
    }
  }

  async function obtenerTopPeliculas() {
    const q = query(
      collection(db, "peliculas"),
      orderBy("promedio", "desc"),
      limit(10)
    );
    const snapshot = await getDocs(q);
    const lista = snapshot.docs.map((docSnap) => {
      const d = docSnap.data();
      const poster = esPosterValido(d.poster) ? d.poster : null;
      return {
        id: docSnap.id,
        titulo: d.titulo,
        promedio: d.promedio || 0,
        poster
      };
    });

    const enriched = await Promise.all(
      lista.map(async (item) => {
        if (item.poster) return item;
        const posterUrl = await obtenerPosterOMDB(item.id);
        if (posterUrl) {
          try {
            await updateDoc(doc(db, "peliculas", item.id), { poster: posterUrl });
          } catch (e) {
            console.error(e);
          }
          return { ...item, poster: posterUrl };
        }
        return item;
      })
    );
    setTopPeliculas(enriched);
  }

  async function obtenerMisCalificaciones(uid) {
    const ref = collection(db, "usuarios", uid, "calificaciones");
    const snapshot = await getDocs(ref);
    const lista = snapshot.docs.map(doc => ({ id: doc.id, ...doc.data() }));
    setMisPeliculas(lista);
  }


  async function obtenerComentarioDesdeTMDB(titulo, anio) {
    try {
      setCargandoComentario(true);

      const yearParam = anio ? `&year=${anio}` : "";

      const res = await fetch(
        `https://api.themoviedb.org/3/search/movie?query=${encodeURIComponent(titulo)}${yearParam}`,
        { headers: TMDB_HEADERS }
      );

      const data = await res.json();

      if (!data.results?.length) {
        setComentario("No hay comentario disponible");
        return;
      }

      const ratingTMDB = data.results[0].vote_average;

      //  Normalización
      const calificacion = Math.round(ratingTMDB);
      // Ejemplo : con math round si una califcacion es 7.5 la redondea a 8 y si es 7.4 la redondea a 7
      const resComentario = await fetch(
        `https://api-comentarios-6h9k.onrender.com/comentario?calificacion=${calificacion}`
      );

      const dataComentario = await resComentario.json();

      setComentario(dataComentario.comentario || "Sin comentario");

    } catch (error) {
      console.error(error);
      setComentario("Error al obtener comentario");
    } finally {
      setCargandoComentario(false);
    }
  }

  //  Componente para mostrar un grupo de proveedores 
  function GrupoProveedores({ label, lista, tipo }) {
    if (!lista?.length) return null;
    const colores = {
      flatrate: { bg: "#1a3a5c", badge: "#2d6a9f", texto: "#90caf9" },
      rent: { bg: "#3a2a10", badge: "#8a5c1a", texto: "#ffc87a" },
      buy: { bg: "#1a3a1a", badge: "#2d7a2d", texto: "#90e090" }
    };
    const c = colores[tipo] || colores.flatrate;
    const etiquetas = { flatrate: "Streaming", rent: "Renta", buy: "Compra" };

    return (
      <div
        className="grupo-proveedor"
        style={{
          background: c.bg,
          padding: "10px 14px",
          marginBottom: "10px"
        }}
      >
        <span style={{
          background: c.badge,
          color: c.texto,
          fontSize: "11px",
          fontWeight: "600",
          padding: "3px 8px",
          borderRadius: "5px",
          letterSpacing: "0.5px",
          textTransform: "uppercase"
        }}>
          {etiquetas[tipo]}
        </span>
        <div style={{ display: "flex", flexWrap: "wrap", gap: "8px", marginTop: "8px", alignItems: "center" }}>
          {lista.slice(0, 8).map(p => (
            p.logo_path ? (
              <img
                key={p.provider_id}
                src={`https://image.tmdb.org/t/p/w45${p.logo_path}`}
                alt={p.provider_name}
                title={p.provider_name}
                style={{ width: "36px", height: "36px", borderRadius: "8px", border: "1px solid rgba(255,255,255,0.15)" }}
              />
            ) : (
              <span key={p.provider_id} style={{ fontSize: "12px", color: c.texto }}>{p.provider_name}</span>
            )
          ))}
        </div>
      </div>
    );
  }

  // Vista de login 
  if (!user) {
    return (
      <div className="login">
        <div className="login-card">
          <h1 className="brand-title">🎬 Buscador de Películas</h1>
          <input type="email" placeholder="Correo" value={email} onChange={e => setEmail(e.target.value)} />
          <input type="password" placeholder="Contraseña" value={password} onChange={e => setPassword(e.target.value)} />
          <div className="login-actions">
            <button type="button" className="btn-primary" onClick={iniciarSesion}>Iniciar sesión</button>
            <button type="button" className="btn-secondary" onClick={registrar}>Registrarse</button>
          </div>
        </div>
      </div>
    );
  }

  // Vista principal 
  return (
    <div className="app-shell">
      <header className="app-header">
        <div className="app-header-inner">
          <div className="brand">
            <span className="brand-mark" aria-hidden>🎬</span>
            <h1 className="brand-title">Buscador de Películas</h1>
          </div>
          <div className="buscador-wrap buscador-wrap--header">
            <div className="buscador">
              <input
                type="text"
                placeholder="Buscar película…"
                value={texto}
                onChange={(e) => setTexto(e.target.value)}
                onKeyDown={(e) => e.key === "Enter" && buscar()}
                aria-label="Buscar película"
              />
              <button type="button" className="btn-primary" onClick={buscar}>Buscar</button>
            </div>
          </div>
          <button type="button" className="btn-logout" onClick={cerrarSesion}>Cerrar sesión</button>
        </div>
      </header>

      <main>
        {cargando && <div className="loader">Buscando…</div>}
        {sinResultados && <p className="sin-resultados">No se encontraron resultados</p>}

        <section className="section section--top10" aria-labelledby="top10-heading">
          <h2 id="top10-heading" className="section-title">Top 10 en la comunidad</h2>
          <div className="top-row top-row--netflix">
            {topPeliculas.map((peli, i) => (
              <article key={peli.id} className="top-card-netflix">
                <span className="top-card-netflix-rank" aria-hidden>{i + 1}</span>
                <div className="top-card-netflix-visual">
                  {peli.poster ? (
                    <img
                      className="top-card-netflix-poster"
                      src={peli.poster}
                      alt=""
                      loading="lazy"
                      decoding="async"
                    />
                  ) : (
                    <div className={`top-card-netflix-bg top-card-netflix-bg--${(i % 6) + 1}`} />
                  )}
                  <div className="top-card-netflix-shade" />
                  <div className="top-card-netflix-meta">
                    <h3 className="top-card-netflix-title">{peli.titulo}</h3>
                    <p className="top-card-netflix-score">⭐ {peli.promedio.toFixed(1)}</p>
                  </div>
                </div>
              </article>
            ))}
          </div>
        </section>

        <section className="section" aria-labelledby="mis-heading">
          <h2 id="mis-heading" className="section-title">Mis calificaciones</h2>
          <div className="row-scroll">
            {misPeliculas.map((peli, i) => (
              <div key={i} className="tarjeta">
                <img src={peli.poster} alt="" />
                <div className="tarjeta-inner">
                  <h3>{peli.titulo}</h3>
                  <p>⭐ {peli.calificacion}</p>
                </div>
                <div className="tarjeta-actions">
                  <button type="button" className="btn-ghost" onClick={(e) => {
                    e.stopPropagation();
                    setMiCalificacion(peli.calificacion);
                    setDetalle({ imdbID: peli.id, Title: peli.titulo, Poster: peli.poster });
                  }}>
                    Editar
                  </button>
                  <button type="button" className="btn-ghost" onClick={(e) => {
                    e.stopPropagation();
                    eliminarCalificacion(peli.id);
                  }}>Eliminar</button>
                </div>
              </div>
            ))}
          </div>
        </section>

        {resultados.length > 0 && (
          <section className="section" aria-labelledby="resultados-heading">
            <h2 id="resultados-heading" className="section-title">Resultados</h2>
            <div className="row-scroll">
              {resultados.map((p) => (
                <div
                  key={p.imdbID}
                  className="tarjeta"
                  role="button"
                  tabIndex={0}
                  onClick={() => verDetalle(p)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" || e.key === " ") {
                      e.preventDefault();
                      verDetalle(p);
                    }
                  }}
                >
                  <img src={p.Poster !== "N/A" ? p.Poster : "https://via.placeholder.com/200x300"} alt="" />
                  <div className="tarjeta-inner">
                    <h3>{p.Title}</h3>
                    <p>{p.Year}</p>
                  </div>
                </div>
              ))}
            </div>
          </section>
        )}
      </main>

      {/* ── Modal ── */}
      {detalle && (
        <div className="modal" role="dialog" aria-modal="true" aria-labelledby="modal-title" onClick={(e) => e.target === e.currentTarget && cerrarModal()}>
          <div className="modal-contenido" onClick={(e) => e.stopPropagation()}>
            <button type="button" className="modal-close" onClick={cerrarModal} aria-label="Cerrar">&times;</button>

            <h2 id="modal-title">{detalle.Title}</h2>

            <div className="modal-layout">
              <div className="modal-poster-wrap">
                <img src={detalle.Poster} alt={detalle.Title} />
              </div>
              <div>
                {detalle.Plot && <p className="modal-plot">{detalle.Plot}</p>}

                <div>
                  {cargandoComentario && <p className="providers-muted">Generando comentario…</p>}
                  {comentario && (
                    <p className="comentario-quote">💬 {comentario}</p>
                  )}
                </div>

                <div className="providers-section">
                  <h3>Dónde ver</h3>

                  {cargandoProveedores && (
                    <p className="providers-muted">Buscando plataformas…</p>
                  )}

                  {!cargandoProveedores && proveedores === null && (
                    <p className="providers-muted">
                      No encontramos esta película en plataformas digitales por ahora.
                    </p>
                  )}

                  {!cargandoProveedores && proveedores && (
                    <>
                      <GrupoProveedores label="Streaming" lista={proveedores.flatrate} tipo="flatrate" />
                      <GrupoProveedores label="Renta" lista={proveedores.rent} tipo="rent" />
                      <GrupoProveedores label="Compra" lista={proveedores.buy} tipo="buy" />

                      {proveedores.link && (
                        <a
                          href={proveedores.link}
                          target="_blank"
                          rel="noreferrer"
                          className="link-justwatch"
                        >
                          Ver disponibilidad completa en JustWatch →
                        </a>
                      )}
                    </>
                  )}
                </div>

                <div className="modal-calificacion">
                  {cargandoCalificacion && <p className="providers-muted">Cargando…</p>}
                  {calificacionGuardada && <p>⭐ Ya calificaste: {calificacionGuardada}</p>}

                  <input
                    type="number"
                    min="1"
                    max="10"
                    placeholder="Tu calificación (1–10)"
                    value={miCalificacion}
                    onChange={(e) => setMiCalificacion(e.target.value)}
                  />
                  <button type="button" className="btn-guardar" onClick={guardarCalificacion}>Guardar calificación</button>
                </div>
              </div>
            </div>

          </div>
        </div>
      )}
    </div>
  );
}