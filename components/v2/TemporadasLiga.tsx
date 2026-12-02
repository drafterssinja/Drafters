'use client';

import { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import * as S from '@/lib/mockupStyles';

// ============================================================================
// LIGAS PRIVADAS: SELECTOR DE TEMPORADA (02/12, Iñi)
// ============================================================================
// "Un desplegable bien arriba, sin recuadro: solo el texto con un triángulo
// hacia abajo, para ir a ver las diferentes temporadas." Datos de
// lp_temporadas (SQL 115). Al entrar en la liga se ve siempre la temporada
// activa; las anteriores se abren con ?ver=1 (ver la página de la liga).

export type Temporada = { id: string; temporada: number; romano: string; estado: 'activa' | 'terminada'; desde: string; terminada_en: string | null; soy_miembro: boolean; actual: boolean };

export default function SelectorTemporada({ temporadas }: { temporadas: Temporada[] }) {
  const [abierto, setAbierto] = useState(false);
  const caja = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    if (!abierto) return;
    const fuera = (e: MouseEvent) => {
      if (caja.current && !caja.current.contains(e.target as Node)) setAbierto(false);
    };
    document.addEventListener('mousedown', fuera);
    return () => document.removeEventListener('mousedown', fuera);
  }, [abierto]);

  const actual = temporadas.find((t) => t.actual);
  if (!actual) return null;
  const varias = temporadas.length > 1;
  const texto = `Temporada ${actual.romano}`;
  if (!varias)
    return <span style={{ fontFamily: "'Barlow Condensed', sans-serif", fontWeight: 800, fontSize: 17, letterSpacing: '0.04em', color: '#F5C94A', textTransform: 'uppercase' }}>{texto}</span>;

  return (
    <div ref={caja} style={{ position: 'relative', alignSelf: 'flex-start' }}>
      <button
        type="button"
        onClick={() => setAbierto((a) => !a)}
        aria-expanded={abierto}
        style={{ width: 'auto', display: 'flex', alignItems: 'center', gap: 7, background: 'none', border: 'none', padding: '2px 0', cursor: 'pointer', fontFamily: "'Barlow Condensed', sans-serif", fontWeight: 800, fontSize: 17, letterSpacing: '0.04em', color: '#F5C94A', textTransform: 'uppercase' }}
      >
        {texto}
        <svg width="11" height="8" viewBox="0 0 11 8" aria-hidden style={{ transform: abierto ? 'rotate(180deg)' : 'none', transition: 'transform .15s' }}>
          <path d="M0 0 H11 L5.5 8 Z" fill="#F5C94A" />
        </svg>
      </button>
      {abierto && (
        <div style={{ position: 'absolute', top: '100%', left: 0, zIndex: 50, marginTop: 6, minWidth: 220, background: '#131917', border: `1px solid ${S.CARD_BORDER}`, borderRadius: 12, boxShadow: '0 12px 30px rgba(0,0,0,.55)', padding: 6, display: 'flex', flexDirection: 'column' }}>
          {temporadas.map((t) => (
            <Link
              key={t.id}
              href={t.estado === 'activa' ? `/v2/liga-privada/${t.id}` : `/v2/liga-privada/${t.id}?ver=1`}
              onClick={() => setAbierto(false)}
              style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10, padding: '9px 10px', borderRadius: 8, textDecoration: 'none', background: t.actual ? 'rgba(245,201,74,0.1)' : 'transparent' }}
            >
              <span style={{ fontFamily: "'Barlow Condensed', sans-serif", fontWeight: 800, fontSize: 17, color: t.actual ? '#F5C94A' : S.TEXT }}>Temporada {t.romano}</span>
              <span style={{ fontSize: 11.5, fontWeight: 700, color: t.estado === 'activa' ? S.ACCENT : S.MUTED_3 }}>{t.estado === 'activa' ? '● En juego' : 'Terminada'}</span>
            </Link>
          ))}
        </div>
      )}
    </div>
  );
}
