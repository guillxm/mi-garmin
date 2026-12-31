/** Lo que se le puede pedir a la IA, en palabras del usuario. Al añadir o quitar herramientas, actualízalo. */
const GROUPS: Array<[string, string[]]> = [
  ["Día a día", ["Resumen de hoy: apretar, ir suave o descansar", "Recuperación: variabilidad cardiaca, pulso en reposo, sueño y estrés", "Informe semanal"]],
  ["Entrenos", ["Lista de actividades y detalle de cada una", "Análisis a fondo de un entreno, con sus series", "Comparar entrenos parecidos", "Mejores marcas"]],
  ["Progreso", ["Carga: forma, fatiga y frescura", "Si el entrenamiento está funcionando", "Evolución de cualquier dato", "Relación entre dos datos, como sueño y rendimiento"]],
  ["Carreras", ["Calendario: añadir, editar y quitar carreras", "Predicción de tiempos y ritmos", "Previsión de forma para el día de la carrera"]],
  ["Consulta", ["Datos de salud, detalle de un día y perfil", "Gráficos y tarjetas dentro del chat", "Actualizar los datos y ver el estado del servidor", "Ayuda para renovar la clave de Garmin"]],
];

export const featuresList = `<details><summary>Qué puedes pedirle a tu IA</summary>${GROUPS.map(([name, items]) => `<h2>${name}</h2><ul>${items.map((i) => `<li>${i}</li>`).join("")}</ul>`).join("")}<p><small>Solo lee de Garmin: no crea ni edita entrenos, ni los envía al reloj. Las carreras se guardan en tu servidor.</small></p></details>`;
