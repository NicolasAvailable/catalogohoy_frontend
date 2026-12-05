// Guarda el formulario "Háblanos de tu negocio" en `landing_leads` (RPC
// submit_landing_lead). Mismas constantes inline que enterprise-lead.ts.
const SUPABASE_URL = "https://yvkurjivijnhliofmfmj.supabase.co";
const SUPABASE_ANON_KEY = "sb_publishable_yYkWS23HI8l698Fl-sK12w_FcqIggPs";

export interface LandingLead {
  name: string;
  business: string;
  phone: string;
  sector: string;
  size: string;
  message: string;
}

export async function saveLandingLead(lead: LandingLead, honeypot = ""): Promise<boolean> {
  try {
    const response = await fetch(`${SUPABASE_URL}/rest/v1/rpc/submit_landing_lead`, {
      method: "POST",
      // keepalive: en el móvil se salta a la app de WhatsApp y la página queda en segundo plano.
      keepalive: true,
      headers: { apikey: SUPABASE_ANON_KEY, "Content-Type": "application/json" },
      body: JSON.stringify({
        p_name: lead.name,
        p_business_name: lead.business,
        p_phone: lead.phone,
        p_sector: lead.sector,
        p_products_range: lead.size,
        p_message: lead.message,
        p_hp: honeypot,
      }),
    });
    return response.ok && (await response.json()) === true;
  } catch {
    return false;
  }
}
