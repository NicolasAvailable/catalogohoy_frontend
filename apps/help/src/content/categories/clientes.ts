import type { Category } from "../types";

export const clientes: Category = {
  slug: "clientes",
  title: "Clientes",
  description: "Tu lista de clientes con su historial de compras, datos de contacto y notas.",
  icon: "Users",
  articles: [
    {
      slug: "lista-de-clientes",
      title: "Tu lista de clientes",
      description: "Cómo se arma y qué información guarda cada cliente.",
      related: ["que-es-el-crm-de-chats", "metricas-de-ordenes"],
      blocks: [
        {
          type: "paragraph",
          text: "En **Clientes** está cada persona que te compró. La lista se llena sola con el nombre y el teléfono de tus órdenes, y también puedes agregar clientes a mano o guardarlos desde un chat con **Guardar cliente**.",
        },
        {
          type: "paragraph",
          text: "Al abrir un cliente ves sus órdenes y puedes guardar su email, cumpleaños, dirección y notas.",
        },
      ],
    },
  ],
};
