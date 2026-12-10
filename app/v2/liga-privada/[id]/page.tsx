'use client';

import { Suspense, useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { useParams, useRouter, useSearchParams } from 'next/navigation';
import { supabase } from '@/lib/supabaseClient';
import * as S from '@/lib/mockupStyles';
import MiEquipoJornada from '@/components/v2/MiEquipoJornada';
import SelectorTemporada, { type Temporada } from '@/components/v2/TemporadasLiga';
import MarcoV2, { Panel } from '@/components/v2/MarcoV2';
import { useSesionV2 } from '@/components/v2/useSesionV2';
import Cargando from '@/components/Cargando';
import CajaContrasena from '@/components/v2/CajaContrasena';
import InvitarAmigos from '@/components/v2/InvitarAmigos';
import { jornadaBonita } from '@/components/v2/LigaDuelos';
import { UsuarioConNivel, useNiveles } from '@/components/v2/Nivel';
import { etiquetasPosicion } from '@/lib/posicionesEmpate';
import { cadaXSegundos, mensajeError } from '@/lib/v2';
import { registrarVistaClasificacion } from '@/lib/actividad';
import ClasificacionLigaPrivada, { type JornadaLP } from '@/components/v2/ClasificacionLigaPrivada';

// ============================================================================
// LIGA PRIVADA (31/10, Iñi) — SQL 71
// ============================================================================
// Todos juegan cada sala. En cada sala: 1º = tantos puntos como miembros, …
// último = 1; sin equipo = 0. Sin final: la termina quien la crea.
// 31/10 (Iñi, SQL 72): las salas las publica un administrador de la liga (quien
// la creó y los que él nombre): solo se elige la jornada o el torneo. Una sala
// por jornada. Sin contraseña (ya estás dentro), sin nº de jugadores ni premio.

type Resultado = { usuario_id: string; nombre: string; tiene_equipo: boolean; total: number | null; puesto: number | null; puntos_liga: number | null; soy_yo: boolean };
type Jornada = { id: string; competicion: string; orden: number; numero?: number; cierre: string | null; estado: 'pendiente' | 'en_juego' | 'terminada'; tengo_equipo: boolean; con_jugadores?: boolean; equipos?: number; resultados: Resultado[] };
type Disponible = { competicion: string; cierre: string; ya: boolean; con_jugadores: boolean };
type Info = {
  id: string;
  nombre: string;
  deporte: 'futbol' | 'golf' | 'tenis';
  competicion: string;
  desde: string;
  estado: 'activa' | 'terminada';
  creador_id: string;
  creador: string;
  soy_miembro: boolean;
  soy_creador: boolean;
  soy_admin?: boolean;
  /** 01/11: el admin de la web puede verla por dentro sin ser miembro. */
  puedo_ver?: boolean;
  miembros: { id: string; nombre: string; soy_yo: boolean; es_admin?: boolean; es_creador?: boolean }[];
  jornadas: Jornada[];
};
type Fila = { usuario_id: string; nombre: string; pj: number; pts: number; victorias: number; puntos_fantasy: number; soy_yo: boolean };

const VERDE = '#3DDC84';
const ORO = '#F0B94D';
const ICONO: Record<string, string> = { futbol: '⚽', golf: '⛳', tenis: '🎾' };
const n1 = (x: number | null | undefined) => (x === null || x === undefined ? '–' : String(Math.round(Number(x) * 10) / 10).replace('.', ','));
function fecha(iso: string | null, conHora = true): string {
  if (!iso) return '';
  return new Intl.DateTimeFormat('es-ES', conHora ? { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Madrid' } : { day: 'numeric', month: 'long', timeZone: 'Europe/Madrid' }).format(new Date(iso));
}
const DEPORTE: Record<string, string> = { futbol: 'Fútbol', golf: 'Golf', tenis: 'Tenis' };

function romanoDe(n: number): string {
  const t: [number, string][] = [[1000, 'M'], [900, 'CM'], [500, 'D'], [400, 'CD'], [100, 'C'], [90, 'XC'], [50, 'L'], [40, 'XL'], [10, 'X'], [9, 'IX'], [5, 'V'], [4, 'IV'], [1, 'I']];
  let r = '';
  for (const [v, l] of t) while (n >= v) { r += l; n -= v; }
  return r;
}

function LigaPrivada() {
  const { id } = useParams<{ id: string }>();
  const router = useRouter();
  const sp = useSearchParams();
  const nueva = sp.get('nueva') === '1';
  // 02/12 (Iñi): temporadas. Con ?ver=1 se ve una temporada anterior; si no, siempre la activa.
  const verAnterior = sp.get('ver') === '1';
  const [temporadas, setTemporadas] = useState<Temporada[]>([]);
  const [empezando, setEmpezando] = useState(false);
  const { perfil, estado } = useSesionV2();
  const [info, setInfo] = useState<Info | null>(null);
  const [tabla, setTabla] = useState<Fila[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [clave, setClave] = useState('');
  const [errorClave, setErrorClave] = useState<string | null>(null);
  const [entrando, setEntrando] = useState(false);
  const [abierta, setAbierta] = useState<string | null>(null);
  const [confirmar, setConfirmar] = useState<'terminar' | 'salir' | null>(null);
  const [copiado, setCopiado] = useState(false);
  const [claveCreada, setClaveCreada] = useState<string | null>(null);
  const [quitar, setQuitar] = useState<string | null>(null);
  // 01/11 (Iñi): el admin de la web puede ver la liga por dentro sin entrar.
  const [verAdmin, setVerAdmin] = useState(false);

  const cargar = useCallback(async () => {
    const [{ data, error: e }, { data: cl }] = await Promise.all([supabase.rpc('lp_info', { p_liga: id }), supabase.rpc('lp_clasificacion', { p_liga: id })]);
    if (e) return setError(mensajeError(e));
    setInfo(data as Info);
    setTabla((cl as Fila[]) ?? []);
    const { data: ts } = await supabase.rpc('lp_temporadas', { p_liga: id });
    setTemporadas((ts as Temporada[]) ?? []);
  }, [id]);

  // Al entrar por una temporada anterior (sin ?ver=1), a la última.
  useEffect(() => {
    if (verAnterior || temporadas.length < 2) return;
    const ultima = temporadas.reduce((a, b) => (b.temporada > a.temporada ? b : a));
    if (ultima.id !== id) router.replace(`/v2/liga-privada/${ultima.id}`);
  }, [temporadas, verAnterior, id, router]);

  async function empezarTemporada() {
    setEmpezando(true);
    setError(null);
    const { data, error: e } = await supabase.rpc('lp_nueva_temporada', { p_liga: id });
    setEmpezando(false);
    if (e) return setError(mensajeError(e));
    router.push(`/v2/liga-privada/${data as string}`);
  }

  useEffect(() => {
    if (estado !== 'ok') return;
    void cargar();
    return cadaXSegundos(() => void cargar(), 60);
  }, [estado, cargar]);

  useEffect(() => {
    if (!nueva) return;
    try {
      setClaveCreada(sessionStorage.getItem(`lp_clave_${id}`));
    } catch {}
  }, [nueva, id]);

  const niveles = useNiveles((info?.miembros ?? []).map((m) => m.id));
  const veoDentro = !!info && (info.soy_miembro || (verAdmin && !!info.puedo_ver));
  useEffect(() => {
    if (info && veoDentro) registrarVistaClasificacion(`lp:${info.id}`, { modo: 'liga_privada', nombre: info.nombre, deporte: info.deporte });
  }, [info?.id, info?.nombre, info?.deporte, veoDentro]); // eslint-disable-line react-hooks/exhaustive-deps

  async function entrar() {
    setEntrando(true);
    setErrorClave(null);
    const { error: e } = await supabase.rpc('lp_unirse', { p_liga: id, p_contrasena: clave.trim() });
    setEntrando(false);
    if (e) return setErrorClave(mensajeError(e));
    await cargar();
  }

  async function terminarOSalir(que: 'terminar' | 'salir') {
    const { error: e } = await supabase.rpc(que === 'terminar' ? 'lp_terminar' : 'lp_salir', { p_liga: id });
    setConfirmar(null);
    if (e) return setError(mensajeError(e));
    if (que === 'salir') router.replace(`/v2/${info?.deporte ?? 'futbol'}?modo=privadas`);
    else await cargar();
  }

  // 05/11 (Iñi): eliminar una liga ya terminada (quien la creó). SQL 104.
  const [confirmarEliminar, setConfirmarEliminar] = useState(false);
  const [eliminando, setEliminando] = useState(false);
  async function eliminar() {
    setEliminando(true);
    setError(null);
    const { error: e } = await supabase.rpc('lp_eliminar', { p_liga: id });
    setEliminando(false);
    setConfirmarEliminar(false);
    if (e) return setError(mensajeError(e));
    router.replace(`/v2/${info?.deporte ?? 'futbol'}?modo=privadas`);
  }

  async function compartir() {
    const url = `${window.location.origin}/v2/liga-privada/${id}`;
    const texto = `Únete a mi liga privada «${info?.nombre}» en Drafters`;
    try {
      if (navigator.share) {
        await navigator.share({ title: 'Drafters', text: texto, url });
        return;
      }
    } catch {
      return;
    }
    try {
      await navigator.clipboard.writeText(`${texto}: ${url}`);
      setCopiado(true);
      setTimeout(() => setCopiado(false), 2500);
    } catch {}
  }

  const dep = info?.deporte ?? 'futbol';
  const jornadas = info?.jornadas ?? [];
  const enJuego = jornadas.filter((j) => j.estado === 'en_juego');
  const pendientes = jornadas.filter((j) => j.estado === 'pendiente');
  const jugadas = jornadas.filter((j) => j.estado !== 'pendiente');
  const proxima = [...jornadas].filter((j) => j.estado === 'pendiente' && j.cierre && new Date(j.cierre).getTime() > Date.now()).sort((a, b) => a.orden - b.orden)[0] ?? null;
  const posiciones = tabla ? etiquetasPosicion(tabla, (f) => f.pts * 1e6 + Number(f.puntos_fantasy)) : [];
  const n = info?.miembros.length ?? 0;

  return (
    <MarcoV2 perfil={perfil} estado={estado} deporte={dep} volverA={`/v2/${dep}?modo=privadas`}>
      {error && <p style={S.errorText}>{error}</p>}
      {!info && !error && <Cargando compacto />}
      {info && (
        <>
          {/* Cabecera */}
          <div style={{ display: 'flex', flexDirection: 'column', gap: 3 }}>
            {/* 02/12 (Iñi): la temporada, bien arriba, con su desplegable. */}
            {temporadas.length > 0 && <SelectorTemporada temporadas={temporadas} />}
            <span style={{ fontSize: 11.5, fontWeight: 800, letterSpacing: '0.06em', textTransform: 'uppercase', color: '#F5C94A' }}>🔒 Liga privada · {ICONO[dep]} {DEPORTE[dep]}</span>
            <span style={{ fontFamily: "'Barlow Condensed', sans-serif", fontWeight: 800, fontSize: 30, color: S.TEXT, lineHeight: 1.05 }}>{info.nombre}</span>
            <span style={{ fontSize: 12.5, color: S.MUTED_2 }}>
              Creada por @{info.creador} · {n} {n === 1 ? 'miembro' : 'miembros'}
              {info.estado === 'terminada' ? ' · Terminada' : ''}
            </span>
          </div>

          {claveCreada && info.soy_creador && (
            <Panel style={{ gap: 6, border: '1px solid rgba(61,220,132,0.4)' }}>
              <span style={{ fontWeight: 800, fontSize: 15, color: VERDE }}>✓ Liga creada</span>
              <span style={{ fontSize: 13, color: S.MUTED, lineHeight: 1.5 }}>
                Pasa a tus amigos el enlace y la contraseña (<b style={{ color: S.TEXT }}>{claveCreada}</b>), o invítalos desde aquí abajo.
              </span>
            </Panel>
          )}

          {/* No soy miembro: entrar con contraseña */}
          {!info.soy_miembro &&
            (info.estado === 'activa' ? (
              <>
                <CajaContrasena que="liga" valor={clave} onChange={setClave} onEnter={() => void entrar()} creador={info.creador} />
                {errorClave && <p style={S.errorText}>{errorClave}</p>}
                <button type="button" disabled={!clave.trim() || entrando} onClick={() => void entrar()} style={{ ...S.primaryButton, opacity: !clave.trim() || entrando ? 0.6 : 1 }}>
                  {entrando ? 'Entrando…' : 'Entrar en la liga'}
                </button>
              </>
            ) : (
              <p style={{ fontSize: 13.5, color: S.MUTED_2 }}>Esta liga ya ha terminado.</p>
            ))}

          {/* 01/11 (Iñi): el admin de la web, además de entrar, puede verla por dentro. */}
          {!info.soy_miembro && info.puedo_ver && (
            <button type="button" onClick={() => setVerAdmin(!verAdmin)} style={{ ...S.secondaryLinkButton, marginTop: 0, borderColor: 'rgba(240,185,77,0.5)', color: ORO }}>
              {verAdmin ? 'Ocultar la liga' : '👁 Ver la liga por dentro (administrador)'}
            </button>
          )}
          {!info.soy_miembro && verAdmin && info.puedo_ver && (
            <span style={{ fontSize: 12, color: S.MUTED_2 }}>Estás viendo la liga como administrador de Drafters: no estás dentro, no juegas ni gastas créditos.</span>
          )}

          {veoDentro && (
            <>
              {/* 02/11 (Iñi): lo más importante, la jornada que está en juego, arriba del todo. */}
              {enJuego.map((j) => {
                const yo = j.resultados.find((r) => r.soy_yo);
                return (
                  <Link
                    key={j.id}
                    href={`/v2/liga-privada/jornada/${j.id}`}
                    style={{ display: 'flex', alignItems: 'center', gap: 12, padding: '14px 14px', borderRadius: 16, textDecoration: 'none', background: 'linear-gradient(135deg, rgba(61,220,132,0.22) 0%, rgba(61,220,132,0.05) 100%)', border: '1px solid rgba(61,220,132,0.55)' }}
                  >
                    <span style={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column', gap: 3 }}>
                      <span style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 11, fontWeight: 800, letterSpacing: '0.06em', textTransform: 'uppercase', color: VERDE }}>
                        <span style={{ width: 8, height: 8, borderRadius: '50%', background: VERDE, animation: 'lp-latido 1.4s ease-in-out infinite' }} />
                        En juego ahora
                      </span>
                      <span style={{ fontFamily: "'Barlow Condensed', sans-serif", fontWeight: 800, fontSize: 22, color: S.TEXT, lineHeight: 1.1, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                        Jornada {j.numero ?? j.orden} · {jornadaBonita(j.competicion, dep)}
                      </span>
                      <span style={{ fontSize: 12.5, color: S.MUTED_2 }}>
                        {yo?.puesto ? `Vas ${yo.puesto}º de ${j.resultados.filter((r) => r.tiene_equipo).length} · ${n1(yo.total)} pts` : 'Clasificación en directo'}
                      </span>
                    </span>
                    <span style={{ flexShrink: 0, padding: '10px 12px', borderRadius: 12, background: VERDE, color: '#04140B', fontFamily: "'Barlow Condensed', sans-serif", fontWeight: 800, fontSize: 15, textTransform: 'uppercase' }}>Ver ›</span>
                  </Link>
                );
              })}
              <style>{'@keyframes lp-latido{50%{opacity:.3}}'}</style>

              {/* Haz tu equipo */}
              {info.soy_miembro && info.estado === 'activa' && proxima && proxima.con_jugadores === false && (
                <Panel style={{ gap: 4 }}>
                  <span style={{ fontSize: 11.5, fontWeight: 800, letterSpacing: '0.06em', textTransform: 'uppercase', color: VERDE }}>Próxima jornada</span>
                  <span style={{ fontFamily: "'Barlow Condensed', sans-serif", fontWeight: 800, fontSize: 22, color: S.TEXT, lineHeight: 1.1 }}>Jornada {proxima.numero ?? proxima.orden} · {jornadaBonita(proxima.competicion, dep)}</span>
                  <span style={{ fontSize: 12.5, color: S.MUTED_2 }}>{dep === 'tenis' ? 'Podrás hacer tu equipo en cuanto salga el cuadro. Te avisamos.' : 'Podrás hacer tu equipo en cuanto estén los jugadores. Te avisamos.'}</span>
                </Panel>
              )}
              {info.soy_miembro && info.estado === 'activa' && proxima && proxima.con_jugadores !== false && (
                <Link
                  href={`/v2/liga-privada/jornada/${proxima.id}/equipo`}
                  style={{ display: 'flex', flexDirection: 'column', gap: 4, padding: 16, borderRadius: 16, textDecoration: 'none', background: proxima.tengo_equipo ? S.PANEL : 'linear-gradient(160deg, #15241C 0%, #111614 70%)', border: `1px solid ${proxima.tengo_equipo ? S.CARD_BORDER : 'rgba(61,220,132,0.45)'}` }}
                >
                  <span style={{ fontSize: 11.5, fontWeight: 800, letterSpacing: '0.06em', textTransform: 'uppercase', color: proxima.tengo_equipo ? S.MUTED_2 : VERDE }}>{proxima.tengo_equipo ? '✓ Ya tienes equipo' : `Próxima jornada · Jornada ${proxima.numero ?? proxima.orden}`}</span>
                  <span style={{ fontFamily: "'Barlow Condensed', sans-serif", fontWeight: 800, fontSize: 22, color: S.TEXT, lineHeight: 1.1 }}>
                    {proxima.tengo_equipo ? 'Cambiar mi equipo' : 'Haz tu equipo'} · {jornadaBonita(proxima.competicion, dep)}
                  </span>
                  <span style={{ fontSize: 12.5, color: S.MUTED_2 }}>Cierra el {fecha(proxima.cierre)}{proxima.tengo_equipo ? '' : ' · 1 crédito'}</span>
                </Link>
              )}
              {/* 24/11 (Iñi): con el equipo hecho, se ve en el campo como en las salas. */}
              {info.soy_miembro && info.estado === 'activa' && proxima && proxima.con_jugadores !== false && proxima.tengo_equipo && (
                <Panel style={{ gap: 8 }}>
                  <MiEquipoJornada ronda={proxima.id} privada deporte={dep} />
                </Panel>
              )}
              {info.soy_miembro && info.estado === 'activa' && !proxima && (
                <Panel style={{ gap: 4 }}>
                  <span style={{ fontWeight: 800, fontSize: 14, color: S.TEXT }}>Todavía no hay jornada para hacer equipo</span>
                  <span style={{ fontSize: 12.5, color: S.MUTED_2, lineHeight: 1.5 }}>
                    {info.soy_admin ? `Créala aquí abajo: solo tienes que elegir ${dep === 'futbol' ? 'la jornada de LaLiga o Champions' : 'el torneo'}.` : `La creará un administrador de la liga (@${info.creador}${info.miembros.filter((m) => m.es_admin && !m.es_creador).map((m) => ` o @${m.nombre}`).join('')}). Te avisamos.`}
                  </span>
                </Panel>
              )}

              {/* 01/11 (Iñi): todos los de la liga (y el admin de Drafters) ven quién ha hecho ya equipo para la siguiente jornada y quién falta. Solo eso: los equipos no se ven hasta que empieza. */}
              {info.estado === 'activa' && proxima && proxima.resultados.length > 0 && (() => {
                const hechos = proxima.resultados.filter((r) => r.tiene_equipo).sort((x, y) => x.nombre.localeCompare(y.nombre));
                const faltan = proxima.resultados.filter((r) => !r.tiene_equipo).sort((x, y) => x.nombre.localeCompare(y.nombre));
                const chip = (r: Resultado, ok: boolean) => (
                  <span key={r.usuario_id} style={{ display: 'inline-flex', alignItems: 'center', gap: 4, padding: '4px 9px', borderRadius: 999, fontSize: 12.5, fontWeight: 700, color: ok ? VERDE : '#FF8A8A', background: ok ? 'rgba(61,220,132,0.10)' : 'rgba(255,92,92,0.08)', border: `1px solid ${ok ? 'rgba(61,220,132,0.35)' : 'rgba(255,92,92,0.30)'}`, maxWidth: '100%', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                    {ok ? '✓' : '·'} @{r.nombre}{r.soy_yo ? ' (tú)' : ''}
                  </span>
                );
                return (
                  <Panel style={{ gap: 8 }}>
                    <span style={S.sectionLabel}>Jornada {proxima.numero ?? proxima.orden} · ¿Quién ha hecho equipo?</span>
                    <span style={{ fontSize: 12, color: S.MUTED_2, marginTop: -4 }}>
                      {hechos.length} de {proxima.resultados.length} · cierra el {fecha(proxima.cierre)}
                    </span>
                    {hechos.length > 0 && (
                      <div style={{ display: 'flex', flexDirection: 'column', gap: 5 }}>
                        <span style={{ fontSize: 11, fontWeight: 800, letterSpacing: '0.05em', textTransform: 'uppercase', color: VERDE }}>Ya tienen equipo ({hechos.length})</span>
                        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>{hechos.map((r) => chip(r, true))}</div>
                      </div>
                    )}
                    {faltan.length > 0 && (
                      <div style={{ display: 'flex', flexDirection: 'column', gap: 5 }}>
                        <span style={{ fontSize: 11, fontWeight: 800, letterSpacing: '0.05em', textTransform: 'uppercase', color: '#FF8A8A' }}>Faltan por hacerlo ({faltan.length})</span>
                        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>{faltan.map((r) => chip(r, false))}</div>
                      </div>
                    )}
                    {faltan.length === 0 && <span style={{ fontSize: 12.5, color: VERDE, fontWeight: 700 }}>¡Todos tienen equipo!</span>}
                  </Panel>
                );
              })()}

              {/* Clasificación (02/11: en directo con la jornada en juego) */}
              <ClasificacionLigaPrivada ligaId={info.id} jornadas={jornadas as unknown as JornadaLP[]} miId={perfil?.id} terminada={info.estado === 'terminada'} />

              {/* 02/11 (Iñi): próximas jornadas (sin empezar) aparte; las jugadas, abajo, con su clasificación. */}
              {/* Si solo hay una y ya sale arriba ("Haz tu equipo"), no se repite; los admins sí la ven (para poder quitarla). */}
              {(jornadas.length === 0 || (pendientes.length > 0 && (pendientes.length > 1 || info.soy_admin || !info.soy_miembro))) && (
              <Panel style={{ gap: 0, padding: '12px 12px 4px' }}>
                <span style={{ ...S.sectionLabel, marginBottom: 6 }}>{pendientes.length === 1 ? 'Próxima jornada' : 'Próximas jornadas'}</span>
                {jornadas.length === 0 && <span style={{ fontSize: 13, color: S.MUTED_2, paddingBottom: 8 }}>Todavía no hay ninguna.</span>}
                {pendientes.map((j, i) => {
                  const yo = j.resultados.find((r) => r.soy_yo);
                  const abiertaJ = abierta === j.id;
                  return (
                    <div key={j.id} style={{ borderTop: i === 0 ? 'none' : '1px solid rgba(255,255,255,0.05)' }}>
                      <button type="button" onClick={() => (j.estado === 'pendiente' ? setAbierta(abiertaJ ? null : j.id) : router.push(`/v2/liga-privada/jornada/${j.id}`))} style={{ width: '100%', display: 'flex', alignItems: 'center', gap: 10, padding: '10px 2px', background: 'none', border: 'none', cursor: 'pointer', textAlign: 'left' }}>
                        <span style={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column', gap: 1 }}>
                          <span style={{ fontWeight: 800, fontSize: 14, color: S.TEXT, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>Jornada {j.numero ?? j.orden} · {jornadaBonita(j.competicion, dep)}</span>
                          <span style={{ fontSize: 11.5, color: j.estado === 'en_juego' ? VERDE : S.MUTED_3 }}>{j.estado === 'terminada' ? 'Terminada' : j.estado === 'en_juego' ? '● En juego' : `Cierra ${fecha(j.cierre)}`}</span>
                        </span>
                        <span style={{ fontSize: 12, color: S.MUTED_2, textAlign: 'right' }}>
                          {!info.soy_miembro ? (j.estado === 'pendiente' ? `${j.resultados.filter((r) => r.tiene_equipo).length}/${j.resultados.length} con equipo` : '') : j.estado === 'pendiente' ? (j.tengo_equipo ? '✓ Equipo hecho' : <span style={{ color: '#FF8A8A' }}>Sin equipo</span>) : yo?.puesto ? `${yo.puesto}º` : 'Sin equipo'}
                        </span>
                        {j.estado === 'terminada' && info.soy_miembro && <span style={{ minWidth: 40, textAlign: 'right', fontFamily: "'Barlow Condensed', sans-serif", fontWeight: 800, fontSize: 16, color: (yo?.puntos_liga ?? 0) > 0 ? VERDE : S.MUTED_3 }}>+{yo?.puntos_liga ?? 0}</span>}
                        <span style={{ color: S.MUTED_3, fontSize: j.estado === 'pendiente' ? 11 : 16 }}>{j.estado !== 'pendiente' ? '›' : abiertaJ ? '▾' : '▸'}</span>
                      </button>
                      {abiertaJ && (
                        <div style={{ display: 'flex', flexDirection: 'column', gap: 4, padding: '0 2px 12px' }}>
                          {j.estado === 'pendiente' ? (
                            <>
                              {/* 01/11 (Iñi): en una jornada sin empezar se ve quién ha hecho ya su equipo (no el equipo). */}
                              <span style={{ fontSize: 12, color: S.MUTED_3, marginBottom: 2 }}>
                                {j.resultados.filter((r) => r.tiene_equipo).length} de {j.resultados.length} han hecho equipo · los equipos se ven cuando empiece la jornada.
                              </span>
                              {[...j.resultados]
                                .sort((x, y) => Number(y.tiene_equipo) - Number(x.tiene_equipo) || x.nombre.localeCompare(y.nombre))
                                .map((r) => (
                                  <div key={r.usuario_id} style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 13 }}>
                                    <span style={{ flex: 1, minWidth: 0, color: r.soy_yo ? VERDE : S.TEXT, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>@{r.nombre}</span>
                                    <span style={{ fontSize: 12, fontWeight: 700, color: r.tiene_equipo ? VERDE : '#FF8A8A' }}>{r.tiene_equipo ? '✓ Equipo hecho' : 'Sin equipo'}</span>
                                  </div>
                                ))}
                            </>
                          ) : (
                            j.resultados.map((r) => (
                              <div key={r.usuario_id} style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 13 }}>
                                <span style={{ width: 28, fontWeight: 800, color: r.puesto === 1 ? ORO : S.MUTED_2 }}>{r.puesto ? `${r.puesto}º` : '–'}</span>
                                <span style={{ flex: 1, minWidth: 0, color: r.soy_yo ? VERDE : S.TEXT, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>@{r.nombre}</span>
                                <span style={{ color: S.MUTED_2 }}>{r.tiene_equipo ? n1(r.total) : 'sin equipo'}</span>
                                {j.estado === 'terminada' && <span style={{ minWidth: 34, textAlign: 'right', fontWeight: 800, color: (r.puntos_liga ?? 0) > 0 ? VERDE : S.MUTED_3 }}>+{r.puntos_liga ?? 0}</span>}
                              </div>
                            ))
                          )}
                          <div style={{ display: 'flex', gap: 8, marginTop: 6 }}>
                            {j.estado !== 'pendiente' && (
                              <Link href={`/v2/liga-privada/jornada/${j.id}`} style={{ ...S.secondaryLinkButton, flex: 1, marginTop: 0, textAlign: 'center', textDecoration: 'none' }}>
                                {info.soy_miembro ? 'Ver los equipos' : 'Ver la clasificación de la jornada'}
                              </Link>
                            )}
                            {j.estado === 'pendiente' && info.soy_miembro && info.estado === 'activa' && j.con_jugadores !== false && j.cierre && new Date(j.cierre).getTime() > Date.now() && (
                              <Link href={`/v2/liga-privada/jornada/${j.id}/equipo`} style={{ ...S.secondaryLinkButton, flex: 1, marginTop: 0, textAlign: 'center', textDecoration: 'none' }}>
                                {j.tengo_equipo ? 'Cambiar mi equipo' : 'Hacer mi equipo'}
                              </Link>
                            )}
                          </div>
                          {j.estado === 'pendiente' && info.soy_admin && info.estado === 'activa' && (
                            quitar === j.id ? (
                              <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginTop: 4 }}>
                                <span style={{ flex: 1, fontSize: 12, color: S.MUTED_2 }}>¿Quitar esta jornada?{j.equipos ? ` Se devuelve el crédito a los ${j.equipos} que ya hicieron equipo.` : ''}</span>
                                <button type="button" onClick={() => setQuitar(null)} style={{ background: 'none', border: 'none', color: S.MUTED, fontSize: 12.5, cursor: 'pointer' }}>
                                  No
                                </button>
                                <button
                                  type="button"
                                  onClick={async () => {
                                    const { error: e } = await supabase.rpc('lp_quitar_sala', { p_jornada: j.id });
                                    setQuitar(null);
                                    if (e) setError(mensajeError(e));
                                    await cargar();
                                  }}
                                  style={{ background: 'none', border: 'none', color: '#FF8A8A', fontWeight: 800, fontSize: 12.5, cursor: 'pointer' }}
                                >
                                  Sí, quitarla
                                </button>
                              </div>
                            ) : (
                              <button type="button" onClick={() => setQuitar(j.id)} style={{ alignSelf: 'flex-start', background: 'none', border: 'none', color: S.MUTED_3, fontSize: 12, cursor: 'pointer', padding: '4px 0' }}>
                                Quitar esta jornada
                              </button>
                            )
                          )}
                        </div>
                      )}
                    </div>
                  );
                })}
              </Panel>
              )}

              {/* 02/11 (Iñi): histórico de jornadas, como en la Liga Drafters: número, a qué pertenecía y su clasificación con puntos. */}
              {jugadas.length > 0 && (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                  <span style={{ fontFamily: "'Barlow Condensed', sans-serif", fontWeight: 800, fontSize: 20, color: S.TEXT }}>Jornadas jugadas</span>
                  {jugadas.map((j) => (
                    <Panel key={j.id} style={{ padding: 12, gap: 8 }}>
                      <div style={{ display: 'flex', alignItems: 'baseline', justifyContent: 'space-between', gap: 8 }}>
                        <span style={{ fontSize: 14.5, fontWeight: 800, color: S.TEXT, minWidth: 0, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                          Jornada {j.numero ?? j.orden} <span style={{ fontWeight: 600, fontSize: 12.5, color: S.MUTED_2 }}>({jornadaBonita(j.competicion, dep)})</span>
                        </span>
                        <span style={{ fontSize: 11.5, fontWeight: 700, color: j.estado === 'en_juego' ? VERDE : S.MUTED_3, whiteSpace: 'nowrap' }}>{j.estado === 'en_juego' ? '● En juego' : 'Terminada'}</span>
                      </div>
                      <div style={{ display: 'flex', flexDirection: 'column', borderRadius: 12, background: '#0E1311', border: '1px solid #1A221E', overflow: 'hidden' }}>
                        {j.resultados.map((r, k) => (
                          <div key={r.usuario_id} style={{ display: 'grid', gridTemplateColumns: '30px 1fr auto 40px', alignItems: 'center', gap: 8, padding: '8px 10px', borderTop: k === 0 ? 'none' : '1px solid #161D1A', background: r.soy_yo ? 'rgba(61,220,132,0.07)' : 'transparent' }}>
                            <span style={{ fontWeight: 800, fontSize: 13, color: r.puesto === 1 ? ORO : S.MUTED_2 }}>{r.puesto ? `${r.puesto}º` : '–'}</span>
                            <span style={{ minWidth: 0, fontSize: 13.5, fontWeight: 700, color: r.soy_yo ? VERDE : S.TEXT, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>@{r.nombre}</span>
                            <span style={{ fontSize: 12.5, color: S.MUTED_2, whiteSpace: 'nowrap' }}>{r.tiene_equipo ? `${n1(r.total)} pts` : 'sin equipo'}</span>
                            <span style={{ textAlign: 'right', fontFamily: "'Barlow Condensed', sans-serif", fontWeight: 800, fontSize: 16, color: j.estado === 'terminada' && (r.puntos_liga ?? 0) > 0 ? VERDE : S.MUTED_3 }}>{j.estado === 'terminada' ? `+${r.puntos_liga ?? 0}` : ''}</span>
                          </div>
                        ))}
                      </div>
                      <Link href={`/v2/liga-privada/jornada/${j.id}`} style={{ alignSelf: 'center', fontSize: 12.5, fontWeight: 800, color: VERDE, textDecoration: 'none', padding: '2px 0' }}>
                        Ver los detalles de la clasificación ›
                      </Link>
                    </Panel>
                  ))}
                  <span style={{ fontSize: 11, color: S.MUTED_3 }}>A la derecha, los puntos de liga de cada jornada (cuentan cuando termina).</span>
                </div>
              )}

              {/* 02/11 (Iñi): crear jornada, más abajo (es cosa de los administradores de la liga). */}
              {info.estado === 'activa' && info.soy_admin && <PublicarSala ligaId={info.id} deporte={dep} onHecho={() => void cargar()} />}

              {/* Miembros e invitar */}
              <Panel style={{ gap: 8 }}>
                <span style={S.sectionLabel}>Miembros ({n})</span>
                <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                  {info.miembros.map((m) => (
                    <div key={m.id} style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                      <span style={{ flex: 1, minWidth: 0, fontSize: 13, fontWeight: 700, color: m.soy_yo ? VERDE : S.TEXT }}>
                        <UsuarioConNivel id={m.id} nombre={m.nombre} nivel={niveles.get(m.id)} miId={perfil?.id} />
                      </span>
                      {m.es_admin && <span style={{ fontSize: 10.5, fontWeight: 800, color: ORO }}>👑 ADMIN</span>}
                      {info.soy_admin && info.estado === 'activa' && !m.es_creador && !m.soy_yo && (
                        <button
                          type="button"
                          onClick={async () => {
                            const { error: e } = await supabase.rpc('lp_hacer_admin', { p_liga: info.id, p_usuario: m.id, p_admin: !m.es_admin });
                            if (e) setError(mensajeError(e));
                            await cargar();
                          }}
                          style={{ border: `1px solid ${S.BORDER}`, background: 'transparent', color: S.MUTED, borderRadius: 8, padding: '4px 8px', fontSize: 11, fontWeight: 700, cursor: 'pointer', flexShrink: 0 }}
                        >
                          {m.es_admin ? 'Quitar admin' : 'Hacer admin'}
                        </button>
                      )}
                    </div>
                  ))}
                </div>
                <span style={{ fontSize: 11.5, color: S.MUTED_3 }}>Los administradores crean las jornadas de la liga.</span>
                {info.soy_miembro && info.estado === 'activa' && (
                  <>
                    <InvitarAmigos ligaId={info.id} dentro={info.miembros.map((m) => m.id)} />
                    <button type="button" onClick={() => void compartir()} style={{ ...S.secondaryLinkButton, marginTop: 0 }}>
                      {copiado ? '✓ Enlace copiado' : '🔗 Compartir el enlace de la liga'}
                    </button>
                    <span style={{ fontSize: 11.5, color: S.MUTED_3 }}>Para entrar necesitan la contraseña. Quien entre juega desde la siguiente jornada que empiece.</span>
                  </>
                )}
              </Panel>

              <Panel style={{ gap: 6 }}>
                <span style={S.sectionLabel}>Cómo se puntúa</span>
                <span style={{ fontSize: 13, color: S.MUTED, lineHeight: 1.5 }}>
                  En cada jornada juegan todos los de la liga y se ordena a todos por los puntos de su equipo: con {Math.max(n, 2)} miembros, el primero suma {Math.max(n, 2)}, el segundo {Math.max(n, 2) - 1}… y el último 1. Quien no hace equipo suma 0. Cada jornada cuenta también para tu nivel. Cada temporada la termina @{info.creador}, y después empieza la siguiente.
                </span>
              </Panel>

              {/* 02/12 (Iñi): con la temporada terminada, empezar la siguiente (mismos miembros, de cero). */}
              {info.estado === 'terminada' && (info.soy_creador || info.soy_admin) && temporadas.length > 0 && temporadas.every((t) => t.temporada <= (temporadas.find((x) => x.actual)?.temporada ?? 0)) && (
                <Panel style={{ gap: 8, border: '1px solid rgba(245,201,74,0.45)' }}>
                  <span style={{ fontFamily: "'Barlow Condensed', sans-serif", fontWeight: 800, fontSize: 20, color: S.TEXT }}>¿Empezáis otra?</span>
                  <span style={{ fontSize: 12.5, color: S.MUTED_2, lineHeight: 1.5 }}>
                    Esta temporada queda guardada con su clasificación y sus jornadas. La nueva tiene los mismos miembros y la misma contraseña, y todos empezáis de cero.
                  </span>
                  <button type="button" disabled={empezando} onClick={() => void empezarTemporada()} style={{ ...S.primaryButton, background: 'linear-gradient(180deg,#FFE08A 0%,#E9B532 55%,#C9921E 100%)', color: '#1A1405', opacity: empezando ? 0.6 : 1 }}>
                    {empezando ? 'Empezando…' : `Empezar la Temporada ${romanoDe((temporadas.find((x) => x.actual)?.temporada ?? 1) + 1)}`}
                  </button>
                </Panel>
              )}

              {/* 10/12 (Iñi): "Terminar la liga" daba a entender que se borraba la liga.
                  Ahora el creador ve un recuadro claro de fin de temporada; los demás, "Salir de la liga". */}
              {info.soy_miembro && info.estado === 'activa' && (() => {
                const rom = temporadas.find((t) => t.actual)?.romano ?? 'I';
                const sig = romanoDe((temporadas.find((t) => t.actual)?.temporada ?? 1) + 1);
                if (confirmar)
                  return (
                    <Panel style={{ gap: 10, border: `1px solid ${confirmar === 'terminar' ? 'rgba(245,201,74,0.5)' : 'rgba(255,138,138,0.4)'}` }}>
                      <span style={{ fontSize: 13.5, color: S.TEXT, lineHeight: 1.5 }}>
                        {confirmar === 'terminar'
                          ? `¿Terminar la Temporada ${rom}? Queda guardada tal cual (clasificación y jornadas) y después podréis empezar la Temporada ${sig} con los mismos miembros. No se borra nada.`
                          : '¿Seguro que quieres salir de la liga?'}
                      </span>
                      <div style={{ display: 'flex', gap: 8 }}>
                        <button type="button" onClick={() => setConfirmar(null)} style={{ ...S.secondaryLinkButton, flex: 1, marginTop: 0 }}>
                          No
                        </button>
                        <button type="button" onClick={() => void terminarOSalir(confirmar)} style={{ ...S.secondaryLinkButton, flex: 1, marginTop: 0, borderColor: confirmar === 'terminar' ? '#F5C94A' : '#FF8A8A', color: confirmar === 'terminar' ? '#F5C94A' : '#FF8A8A' }}>
                          {confirmar === 'terminar' ? `Sí, terminar la Temporada ${rom}` : 'Sí, salir'}
                        </button>
                      </div>
                    </Panel>
                  );
                if (info.soy_creador)
                  return (
                    <Panel style={{ gap: 8, border: '1px solid rgba(245,201,74,0.35)' }}>
                      <span style={{ fontSize: 11, fontWeight: 800, letterSpacing: '0.06em', textTransform: 'uppercase', color: '#F5C94A' }}>Fin de temporada</span>
                      <span style={{ fontSize: 12.5, color: S.MUTED_2, lineHeight: 1.5 }}>
                        Cuando decidáis que la Temporada {rom} ha acabado, termínala aquí. Queda guardada con su clasificación y sus jornadas (siempre se puede ver desde «Temporada ▾», arriba) y podréis empezar la Temporada {sig} con los mismos miembros. La liga no se borra.
                      </span>
                      <button type="button" onClick={() => setConfirmar('terminar')} style={{ ...S.primaryButton, background: 'linear-gradient(180deg,#FFE08A 0%,#E9B532 55%,#C9921E 100%)', color: '#1A1405' }}>
                        🏁 Terminar la Temporada {rom}
                      </button>
                    </Panel>
                  );
                return (
                  <button type="button" onClick={() => setConfirmar('salir')} style={{ background: 'none', border: 'none', color: '#FF8A8A', fontSize: 13, cursor: 'pointer', padding: 8 }}>
                    Salir de la liga
                  </button>
                );
              })()}

              {/* 05/11 (Iñi): eliminar la liga cuando ya está terminada. */}
              {info.estado === 'terminada' && (info.soy_creador || info.puedo_ver) &&
                (confirmarEliminar ? (
                  <Panel style={{ gap: 10, border: '1px solid rgba(255,138,138,0.4)' }}>
                    <span style={{ fontSize: 13.5, color: S.TEXT, lineHeight: 1.5 }}>
                      ¿Seguro que quieres eliminar la liga? Desaparece para todos sus miembros, con su clasificación y sus jornadas. Lo que cada uno ha ganado de nivel no se pierde.
                    </span>
                    <div style={{ display: 'flex', gap: 8 }}>
                      <button type="button" onClick={() => setConfirmarEliminar(false)} style={{ ...S.secondaryLinkButton, flex: 1, marginTop: 0 }}>
                        No
                      </button>
                      <button type="button" disabled={eliminando} onClick={() => void eliminar()} style={{ ...S.secondaryLinkButton, flex: 1, marginTop: 0, borderColor: '#FF8A8A', color: '#FF8A8A', opacity: eliminando ? 0.6 : 1 }}>
                        {eliminando ? 'Eliminando…' : 'Sí, eliminarla'}
                      </button>
                    </div>
                  </Panel>
                ) : (
                  <button type="button" onClick={() => setConfirmarEliminar(true)} style={{ background: 'none', border: 'none', color: '#FF8A8A', fontSize: 13, cursor: 'pointer', padding: 8 }}>
                    🗑 {temporadas.length > 1 ? 'Eliminar esta temporada' : 'Eliminar la liga'}
                  </button>
                ))}
              {info.estado === 'terminada' && (info.soy_creador || info.puedo_ver) && error && <p style={S.errorText}>{error}</p>}
            </>
          )}
        </>
      )}
    </MarcoV2>
  );
}

export default function PaginaLigaPrivada() {
  return (
    <Suspense fallback={<Cargando />}>
      <LigaPrivada />
    </Suspense>
  );
}

// Publicar la sala de una jornada / torneo: solo se elige cuál (31/10, Iñi).
function PublicarSala({ ligaId, deporte, onHecho }: { ligaId: string; deporte: 'futbol' | 'golf' | 'tenis'; onHecho: () => void }) {
  const [abierto, setAbierto] = useState(false);
  const [lista, setLista] = useState<Disponible[] | null>(null);
  const [elegida, setElegida] = useState<string | null>(null);
  const [enviando, setEnviando] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [hecho, setHecho] = useState<string | null>(null);

  async function abrir() {
    setAbierto(true);
    setHecho(null);
    const { data } = await supabase.rpc('lp_competiciones_para_liga', { p_liga: ligaId });
    setLista((data as Disponible[]) ?? []);
  }
  async function publicar() {
    if (!elegida) return;
    setEnviando(true);
    setError(null);
    const { error: e } = await supabase.rpc('lp_publicar_sala', { p_liga: ligaId, p_competicion: elegida });
    setEnviando(false);
    if (e) return setError(mensajeError(e));
    setHecho(jornadaBonita(elegida, deporte));
    setElegida(null);
    setAbierto(false);
    onHecho();
  }

  if (!abierto) {
    return (
      <>
        {hecho && <span style={{ fontSize: 13, color: VERDE, fontWeight: 700 }}>✓ Jornada creada ({hecho}). Ya pueden hacer su equipo.</span>}
        <button type="button" onClick={() => void abrir()} style={{ ...S.primaryButton, background: 'linear-gradient(180deg,#FFE08A 0%,#E9B532 55%,#C9921E 100%)', marginTop: 0 }}>
          ＋ Crear jornada
        </button>
      </>
    );
  }
  const libres = (lista ?? []).filter((d) => !d.ya);
  const ya = (lista ?? []).filter((d) => d.ya);
  return (
    <Panel style={{ gap: 10, border: '1.5px solid #F5C94A' }}>
      <span style={{ fontWeight: 800, fontSize: 15, color: S.TEXT }}>¿{deporte === 'futbol' ? 'Qué jornada de LaLiga o Champions' : 'Qué torneo'} se juega?</span>
      <span style={{ fontSize: 12, color: S.MUTED_2, lineHeight: 1.45, marginTop: -6 }}>Juegan todos los de la liga y puntúa para la clasificación. Cada {deporte === 'futbol' ? 'jornada' : 'torneo'} solo se puede crear una vez.</span>
      {lista === null ? (
        <Cargando compacto />
      ) : libres.length === 0 ? (
        <span style={{ fontSize: 13, color: S.MUTED_2 }}>Ahora mismo no hay {deporte === 'futbol' ? 'jornadas' : 'torneos'} disponibles{ya.length ? ' que no estén ya creados' : ''}.</span>
      ) : (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
          {libres.map((d) => (
            <button
              key={d.competicion}
              type="button"
              onClick={() => setElegida(d.competicion)}
              style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '11px 12px', borderRadius: 10, cursor: 'pointer', textAlign: 'left', background: elegida === d.competicion ? 'rgba(40,70,140,0.42)' : 'transparent', border: `1.5px solid ${elegida === d.competicion ? '#F5C94A' : S.BORDER}` }}
            >
              <span style={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column', gap: 1 }}>
                <span style={{ fontWeight: 800, fontSize: 14, color: S.TEXT }}>{jornadaBonita(d.competicion, deporte)}</span>
                <span style={{ fontSize: 11.5, color: S.MUTED_3 }}>
                  Empieza {fecha(d.cierre)}
                  {!d.con_jugadores ? (deporte === 'tenis' ? ' · cuadro pendiente' : ' · jugadores pendientes') : ''}
                </span>
              </span>
              <span style={{ width: 18, height: 18, borderRadius: '50%', border: `2px solid ${elegida === d.competicion ? '#F5C94A' : S.BORDER}`, background: elegida === d.competicion ? '#F5C94A' : 'transparent', flexShrink: 0 }} />
            </button>
          ))}
        </div>
      )}
      {ya.length > 0 && <span style={{ fontSize: 11.5, color: S.MUTED_3 }}>Ya creadas: {ya.map((d) => jornadaBonita(d.competicion, deporte)).join(', ')}.</span>}
      {error && <p style={S.errorText}>{error}</p>}
      <div style={{ display: 'flex', gap: 8 }}>
        <button type="button" onClick={() => setAbierto(false)} style={{ ...S.secondaryLinkButton, flex: 1, marginTop: 0 }}>
          Cancelar
        </button>
        <button type="button" disabled={!elegida || enviando} onClick={() => void publicar()} style={{ ...S.primaryButton, flex: 1, marginTop: 0, background: 'linear-gradient(180deg,#FFE08A 0%,#E9B532 55%,#C9921E 100%)', opacity: !elegida || enviando ? 0.5 : 1 }}>
          {enviando ? 'Creando…' : 'Crear jornada'}
        </button>
      </div>
    </Panel>
  );
}
