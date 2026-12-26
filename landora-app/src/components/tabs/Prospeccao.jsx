import { useEffect, useRef, useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";

// Aba Prospecção: o Radar de Prospecção (pasta radar-prospeccao/) carregado dentro do app.
// A página /radar/ roda no mesmo endereço do app, então o login é o mesmo e não pede senha de novo.
// ?empresa=ID (vindo da Agenda ou de um lead) já abre a ficha dela.
export default function Prospeccao() {
  const frame = useRef(null);
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const [company] = useState(() => params.get("empresa") || "");

  // O Radar pede para abrir um lead do app. Só vale vindo desta página, e só para a aba Leads.
  useEffect(() => {
    const onMessage = (e) => {
      if (e.origin !== window.location.origin || e.source !== frame.current?.contentWindow) return;
      const id = e.data?.landora === "abrir-lead" ? String(e.data.id || "") : "";
      if (/^[\w-]{1,80}$/.test(id)) navigate(`/leads?abrir=${id}`);
    };
    window.addEventListener("message", onMessage);
    return () => window.removeEventListener("message", onMessage);
  }, [navigate]);

  return (
    <div className="radar-tab">
      <iframe
        ref={frame}
        className="radar-frame"
        src={`/radar/?embed=1${company ? `&empresa=${encodeURIComponent(company)}` : ""}#inicio`}
        title="Radar de Prospecção"
        allow="clipboard-write; geolocation"
      />
    </div>
  );
}
