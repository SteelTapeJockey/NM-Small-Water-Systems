/* Spanish labels for the Small Water Systems Drought Tool. Used only when the page is in Spanish (the ES button in the header).
   t:  whole labels, matched exactly (spaces trimmed). Labels joined by " · " are matched part by part.
   re: patterns for labels with numbers in them.
   Sentences that carry figures (next steps, help, board summary) are written in both languages in app.js with tx(); the Help is
   in i18n-es-help.js. System, well and place names are never translated. */
(window.SWS_ES = window.SWS_ES || {}).t = {
  // header, panels, tabs
  'Small Water Systems Drought Tool': 'Herramienta de Sequía para Sistemas de Agua Pequeños',
  'Copy link': 'Copiar enlace', 'Reset all': 'Restablecer todo', 'Help': 'Ayuda', 'How the tool works': 'Cómo funciona la herramienta',
  'Area Filter': 'Filtro de área', '⬠ Area Filter': '⬠ Filtro de área', 'Data Filters': 'Filtros de datos', '☰ Data Filters': '☰ Filtros de datos',
  'Systems': 'Sistemas', 'Summary': 'Resumen', 'Overview': 'Panorama', 'Water levels': 'Niveles de agua', 'Drought': 'Sequía', 'Precipitation': 'Precipitación', 'Pumping': 'Bombeo',
  'Choose': 'Elegir', 'Map': 'Mapa', 'Data': 'Datos', 'Details': 'Detalles', 'Details ›': 'Detalles ›', 'Show the list ›': 'Ver la lista ›',
  'Choose systems': 'Elegir sistemas', 'Choose a system': 'Elija un sistema', 'No system selected.': 'Ningún sistema seleccionado.', 'Selected system': 'Sistema seleccionado',
  'Close': 'Cerrar', 'Cancel': 'Cancelar', 'Finish': 'Terminar', 'Search': 'Buscar', 'Clear': 'Quitar', '✕ Clear': '✕ Quitar', '✕ Clear all': '✕ Quitar todos',
  'Clear selection': 'Quitar selección', '✕ Clear selection': '✕ Quitar selección', 'Clear these filters': 'Quitar estos filtros', 'Reset area & filters': 'Restablecer área y filtros', 'Reset map': 'Restablecer mapa',
  'Print': 'Imprimir', 'Board': 'Junta', 'Board summary': 'Resumen para la junta', 'Add to candidates': 'Agregar a candidatos', 'Candidate': 'Candidato', 'Candidates:': 'Candidatos:',
  'Switch light / dark': 'Cambiar claro / oscuro', 'Switch light or dark theme': 'Cambiar a tema claro u oscuro',
  // area filter
  'Where to look.': 'Dónde buscar.', 'Draw on the map': 'Dibujar en el mapa', '⬠ Draw an area': '⬠ Dibujar un área', 'County': 'Condado', 'Add a county…': 'Agregar un condado…',
  'Add a subbasin…': 'Agregar una subcuenca…', 'Add a watershed…': 'Agregar una cuenca…', 'Show all county boundaries': 'Mostrar todos los límites de condado',
  '(USGS Watershed Boundary Dataset)': '(Conjunto de Datos de Límites de Cuencas del USGS)', 'Your own boundary': 'Su propio límite', 'Upload a boundary': 'Subir un límite',
  'No area chosen: all of New Mexico.': 'Ningún área elegida: todo Nuevo México.', 'Click the first point': 'Haga clic en el primer punto', 'Zoom to them': 'Acercar a ellas', 'Zoom to it': 'Acercar',
  'Remove this area': 'Quitar esta área', 'Area': 'Área', 'New Mexico': 'Nuevo México', 'New Mexico, statewide': 'Nuevo México, todo el estado',
  // data filters
  'Systems listed': 'Sistemas en la lista', 'All public water systems': 'Todos los sistemas públicos de agua', 'All systems': 'Todos los sistemas', 'Small community': 'Comunitario pequeño',
  'Small community systems': 'Sistemas comunitarios pequeños', 'Thornburg Monitoring': 'Monitoreo Thornburg', 'Thornburg Monitoring:': 'Monitoreo Thornburg:', 'Network': 'Red',
  'Any size': 'Cualquier tamaño', 'Any type': 'Cualquier tipo', 'Any NMED office': 'Cualquier oficina de NMED', 'Any pumping': 'Cualquier bombeo', 'All': 'Todos', 'Size': 'Tamaño', 'Type': 'Tipo',
  'Community': 'Comunitario', 'Non-transient non-community': 'No transitorio no comunitario', 'Transient non-community': 'Transitorio no comunitario',
  'NMED office': 'Oficina de NMED', 'NMED Santa Fe Area Office': 'Oficina de Área de NMED en Santa Fe', 'NMED Las Cruces Area Office': 'Oficina de Área de NMED en Las Cruces',
  'Metered': 'Con medidor', 'Metered pumping': 'Bombeo medido', 'No metered pumping': 'Sin bombeo medido', 'Metered, with checks to make': 'Con medidor, con revisiones pendientes',
  'Water-level monitoring': 'Monitoreo del nivel del agua', 'Monitoring': 'Monitoreo', 'Measured in or after': 'Medido en o después de', 'Nearby wells within': 'Pozos cercanos a menos de',
  'Within': 'A menos de', 'within': 'a menos de', 'mi of a supply well': 'mi de un pozo de suministro', 'Count nearby wells of unknown depth': 'Contar pozos cercanos de profundidad desconocida',
  'Match by geologic unit where it\'s recorded': 'Comparar por unidad geológica donde esté registrada', 'Only candidates': 'Solo candidatos', 'Drought Monitor this week': 'Monitor de Sequía esta semana', 'Wildfire perimeters, last five years': 'Perímetros de incendios, últimos cinco años', 'Colonias (HUD)': 'Colonias (HUD)', 'OSE declared groundwater basins': 'Cuencas de agua subterránea declaradas por la OSE', 'OSE water-right regulation areas': 'Áreas con reglas de derechos de agua de la OSE',
  // legend groups and the flood and wildfire hazard layers
  'Wildfire': 'Incendios forestales', 'Flood (FEMA)': 'Inundación (FEMA)', 'Land and boundaries': 'Terrenos y límites',
  // the System support tab
  'System support': 'Apoyo al sistema',
  'A Thornburg Foundation tool': 'Una herramienta de la Fundación Thornburg',
  "Built with support from the Thornburg Foundation's Water initiative": 'Construida con el apoyo de la iniciativa de Agua de la Fundación Thornburg',
  'Regionalization efforts (RCAC)': 'Esfuerzos de regionalización (RCAC)',
  'The regionalization efforts RCAC maps in New Mexico: systems joining up to share an operator, a source, billing or a board. Hover for the effort, click for the system RCAC ties it to':
    'Los esfuerzos de regionalización que RCAC mapea en Nuevo México: sistemas que se unen para compartir un operador, una fuente, la facturación o una junta. Pase el puntero para ver el esfuerzo, haga clic para ver el sistema al que RCAC lo vincula',
  "Next steps in WaterTAP's terms, where to get help, RCAC in New Mexico and NM Rural Water Association programs":
    'Próximos pasos en los términos de WaterTAP, dónde pedir ayuda, RCAC en Nuevo México y los programas de la Asociación de Agua Rural de Nuevo México',
  'Climate (PRISM)': 'Clima (PRISM)',
  'Average yearly precipitation (1991–2020)': 'Precipitación promedio anual (1991–2020)',
  'Average temperature (1981–2010)': 'Temperatura promedio (1981–2010)',
  'PRISM 30-year average yearly precipitation in inches, the current 1991–2020 normals, through Portland State for the USDA-NRCS. Hover or click for the figure at a point; a click also gives the average low, mean and high temperature there':
    'Precipitación promedio anual de 30 años de PRISM en pulgadas, las normales actuales 1991–2020, a través de Portland State para el USDA-NRCS. Pase el puntero o haga clic para ver la cifra en un punto; un clic también da la temperatura mínima, media y máxima promedio ahí',
  'PRISM 30-year average temperature in °F, through NM EMNRD. Still the 1981–2010 normals: every 1991–2020 temperature service that can be reached is tiles-only and cannot answer a click. Hover or click for the figure at a point':
    'Temperatura promedio de 30 años de PRISM en °F, a través de NM EMNRD. Siguen siendo las normales 1981–2010: todo servicio de temperatura 1991–2020 al que se puede llegar es solo de mosaicos y no puede responder a un clic. Pase el puntero o haga clic para ver la cifra en un punto',
  'Public lands': 'Terrenos públicos', 'County boundaries': 'Límites de condados',
  'Terrain': 'Relieve', 'Topographic (shades public land)': 'Topográfico (sombrea terrenos públicos)',
  'Who manages the surface: BLM, Forest Service, Park Service, tribal land through the Bureau of Indian Affairs, state and the rest, from the BLM national Surface Management Agency layer. Hover for the manager under the pointer, click for more':
    'Quién administra la superficie: BLM, Servicio Forestal, Servicio de Parques, tierra tribal a través de la Oficina de Asuntos Indígenas, estatal y el resto, de la capa nacional de Agencia de Administración de Superficie de la BLM. Pase el puntero para ver quién administra debajo, haga clic para más',
  'Every county outline. The same switch is in Area Filter; either one works':
    'Cada contorno de condado. El mismo interruptor está en Filtro de área; cualquiera funciona',
  'Wildfire hazard potential (USFS)': 'Potencial de peligro de incendio (USFS)',
  'Flood hazard zones': 'Zonas de peligro de inundación', 'Where FEMA has mapped flooding': 'Dónde FEMA ha mapeado inundaciones',
  'Forest Service Wildfire Hazard Potential 2024: how hard a fire here would be to manage, in five classes. Hover for the class under the pointer, click for the class and what surrounds the point':
    'Potencial de Peligro de Incendio 2024 del Servicio Forestal: qué tan difícil sería manejar un incendio aquí, en cinco clases. Pase el puntero para ver la clase debajo, haga clic para ver la clase y lo que rodea al punto',
  'FEMA National Flood Hazard Layer flood zones, shown at every zoom; hover for the zone under the pointer, click for the zone, base flood elevation and depth. Zoomed out, one click covers a lot of ground and catches several zones, and it says how wide':
    'Zonas de inundación de la Capa Nacional de Peligro de Inundación de FEMA, mostradas en cualquier nivel de acercamiento; pase el puntero para ver la zona debajo, haga clic para ver la zona, la elevación base de inundación y la profundidad. Alejado, un clic abarca mucho terreno y capta varias zonas, y lo indica',
  'Where a FEMA flood study exists at all. Outside it, no flood zone is drawn because none has been mapped, which is not the same as no flood risk':
    'Dónde existe un estudio de inundación de FEMA. Fuera de esa área no se dibuja ninguna zona porque no se ha mapeado, lo cual no es lo mismo que no haber riesgo de inundación',
  'Water level now': 'Nivel del agua ahora', 'Level now': 'Nivel ahora', 'Your choices': 'Sus decisiones', 'Your choices:': 'Sus decisiones:', 'Save as file': 'Guardar como archivo', 'Load a file': 'Cargar un archivo',
  'Use these for every system': 'Usar estos para todos los sistemas', 'Change in Data Filters': 'Cambiar en Filtros de datos', 'in Data Filters.': 'en Filtros de datos.',
  // list
  'System': 'Sistema', 'System ▲': 'Sistema ▲', 'People': 'Personas', 'people': 'personas', 'Wells': 'Pozos', 'Supply wells': 'Pozos de suministro', 'OSE matched': 'Asociados a la OSE',
  'Level ft/yr': 'Nivel pies/año', 'Pumped AF': 'Bombeo AF', 'Pump chg': 'Cambio bombeo', 'latest AF': 'último AF', 'Table (CSV)': 'Tabla (CSV)', 'Screening table (CSV)': 'Tabla de revisión (CSV)',
  'Well matches (CSV)': 'Asociaciones de pozos (CSV)', 'Pumping checks (CSV)': 'Revisión del bombeo (CSV)', 'Everything listed': 'Todo lo de la lista', 'All systems listed': 'Todos los sistemas de la lista',
  'Showing only the selected system,': 'Solo se muestra el sistema seleccionado,', 'show the selected system.': 'muestran el sistema seleccionado.',
  // statuses and words in cells
  'Normal': 'Normal', 'normal': 'normal', 'Watch': 'Vigilancia', 'watch': 'vigilancia', 'Warning': 'Advertencia', 'warning': 'advertencia', 'Critical': 'Crítico', 'critical': 'crítico',
  'not significant': 'no significativo', 'old': 'antiguo', 'older': 'más antiguo', 'No current status': 'Sin estado actual', 'No current status:': 'Sin estado actual:', 'few readings': 'pocas lecturas',
  'Rising': 'Subiendo', 'none': 'ninguno', 'nearby': 'cercano', 'nearby only': 'solo cercano', 'own well': 'pozo propio', 'supply well': 'pozo de suministro', 'supply': 'suministro',
  'a supply well is measured': 'se mide un pozo de suministro', 'no well that counts': 'ningún pozo que cuente', 'no well, or too few readings': 'ningún pozo, o muy pocas lecturas',
  'no reading in two years': 'ninguna lectura en dos años', 'depth unknown': 'profundidad desconocida', 'depth ?': 'profundidad ?', 'metered': 'con medidor', 'no metered pumping found': 'no se encontró bombeo medido',
  'no record matched': 'ningún registro asociado', 'best match': 'mejor coincidencia', 'small': 'pequeño', 'very small': 'muy pequeño', 'medium': 'mediano', 'large': 'grande', 'very large': 'muy grande',
  'mutual domestic': 'asociación mutua doméstica', 'abnormally dry': 'anormalmente seco', 'moderate drought': 'sequía moderada', 'severe drought': 'sequía severa', 'extreme drought': 'sequía extrema',
  'exceptional drought': 'sequía excepcional', 'not dry': 'sin sequedad', 'In drought': 'En sequía', 'falling, trend unclear': 'bajando, tendencia incierta', 'similar depth': 'profundidad parecida',
  'same aquifer': 'mismo acuífero', 'acre-feet': 'acre-pies', 'gallons per person per day': 'galones por persona por día', 'Gallons per person per day': 'Galones por persona por día',
  'Gallons per person per day:': 'Galones por persona por día:', 'years': 'años', 'each well': 'cada pozo', 'and': 'y', 'and pick': 'y elija', 'whole record': 'todo el registro',
  'supply wells only': 'solo pozos de suministro', 'wells of unknown depth': 'pozos de profundidad desconocida', 'don\'t count': 'no cuentan', 'italics': 'cursiva', 'summary': 'resumen',
  // overview
  'Supply wells and springs': 'Pozos de suministro y manantiales', 'Supply well (NMED)': 'Pozo de suministro (NMED)', 'OSE well record': 'Registro de pozo de la OSE', 'OSE record': 'Registro de la OSE',
  'Depth': 'Profundidad', 'Well depth': 'Profundidad del pozo', 'Supply-well depth': 'Profundidad del pozo de suministro', 'Pump intake': 'Toma de la bomba', 'OSE year': 'Año de la OSE',
  'This is the well': 'Este es el pozo', 'Not this well': 'No es este pozo', 'Service area (OSE)': 'Área de servicio (OSE)', 'Service areas (OSE)': 'Áreas de servicio (OSE)',
  'Compared with other systems': 'Comparado con otros sistemas', 'Compared with the state': 'Comparado con el estado', 'Storage holds': 'El almacenamiento alcanza para',
  'gallons of storage (NMED)': 'galones de almacenamiento (NMED)', 'Next steps and where to get help': 'Próximos pasos y dónde pedir ayuda', 'Where to get help': 'Dónde pedir ayuda',
  'Notes and priorities': 'Notas y prioridades', 'Nothing flagged by this tool.': 'Esta herramienta no señala nada.', 'Open WaterTAP ↗': 'Abrir WaterTAP ↗',
  'Environmental Management': 'Gestión Ambiental', 'Infrastructure': 'Infraestructura', 'Capacity Building and Planning': 'Desarrollo de Capacidades y Planificación', 'Water Rights': 'Derechos de Agua',
  'Conservation Planning': 'Planificación de la Conservación', 'Transfer Water Rights': 'Transferir Derechos de Agua',
  'Rural Community Assistance Corporation (RCAC)': 'Rural Community Assistance Corporation (RCAC)', 'New Mexico Rural Water Association': 'Asociación de Agua Rural de Nuevo México (NMRWA)',
  'Southwest Environmental Finance Center, UNM': 'Centro de Finanzas Ambientales del Suroeste, UNM', 'NMED Drinking Water Bureau: assistance': 'Buró de Agua Potable de NMED: asistencia',
  // water levels
  'Water levels and drought triggers': 'Niveles de agua y umbrales de sequía', 'Well to chart': 'Pozo a graficar', 'Well in the chart': 'Pozo en la gráfica', 'Chart well:': 'Pozo de la gráfica:',
  'Compare wells on the chart': 'Comparar pozos en la gráfica', 'Wells to add to the chart': 'Pozos para agregar a la gráfica', 'Its colour on the chart': 'Su color en la gráfica',
  'Add other wells to the chart': 'Agregar otros pozos a la gráfica', 'Show': 'Mostrar', 'Baseline': 'Línea base', 'from': 'desde', 'to': 'hasta', 'From': 'Desde',
  'Shade drought weeks': 'Sombrear semanas de sequía', 'Leave out pumped readings': 'Dejar fuera lecturas de bombeo', 'Readings and status (CSV)': 'Lecturas y estado (CSV)',
  'Status and triggers': 'Estado y umbrales', 'Water-level trend:': 'Tendencia del nivel del agua:', 'Close to the bottom': 'Cerca del fondo', 'Near the bottom of the well (supply wells)': 'Cerca del fondo del pozo (pozos de suministro)',
  'falling faster than': 'bajando más rápido que', 'Trend over the last': 'Tendencia en los últimos', '% of a supply well\'s depth': '% de la profundidad de un pozo de suministro', '% of its depth': '% de su profundidad',
  'Latest reading': 'Última lectura', 'Latest reading:': 'Última lectura:', 'Monthly depth to water': 'Profundidad mensual al agua', 'Typical range (middle half of the record)': 'Rango típico (mitad central del registro)',
  'Depth to water (ft below land surface)': 'Profundidad al agua (pies bajo la superficie)', 'Water levels chart': 'Gráfica de niveles de agua', 'down is falling': 'abajo es bajando', 'down means the water is deeper': 'abajo significa que el agua está más profunda',
  'Geologic unit:': 'Unidad geológica:', 'Supply wells\' geologic unit:': 'Unidad geológica de los pozos de suministro:', 'Nearby well:': 'Pozo cercano:', 'Supply well:': 'Pozo de suministro:',
  'Nearby well with water levels': 'Pozo cercano con niveles de agua', 'Nearby well, depth unknown (not counted)': 'Pozo cercano, profundidad desconocida (no cuenta)',
  'Supply well with water levels': 'Pozo de suministro con niveles de agua', 'Supply well or spring, no water levels': 'Pozo de suministro o manantial, sin niveles de agua',
  'Click a diamond or triangle to chart it.': 'Haga clic en un rombo o triángulo para graficarlo.', 'Spike against typical readings': 'Pico frente a las lecturas típicas',
  'PNG': 'PNG', 'How to read this': 'Cómo leer esto', 'Explanation': 'Explicación',
  // drought tab
  'Drought Monitor:': 'Monitor de Sequía:', 'Drought Monitor: loading…': 'Monitor de Sequía: cargando…', 'Loading this week\'s map…': 'Cargando el mapa de esta semana…', 'Drought:': 'Sequía:',
  'Precipitation and the drought indicator': 'Precipitación y el indicador de sequía', 'Precipitation period': 'Periodo de precipitación', 'Calendar years': 'Años calendario',
  'Water years (Oct–Sep)': 'Años hidrológicos (oct.–sep.)', 'Drought indicator:': 'Indicador de sequía:', 'How long a period of precipitation matters': 'Qué tan largo es el periodo de precipitación que importa',
  'Could it be chance?': '¿Podría ser casualidad?', 'Remove long-term trend': 'Quitar la tendencia de largo plazo', 'Precipitation PNG': 'Precipitación PNG', 'Precipitation and comparison (CSV)': 'Precipitación y comparación (CSV)',
  'Weekly figures (CSV)': 'Cifras semanales (CSV)', 'U.S. Drought Monitor': 'Monitor de Sequía de EE. UU.',
  // pumping tab
  'Metered pumping (OSE)': 'Bombeo medido (OSE)', 'Metered pumping by year': 'Bombeo medido por año', 'Metered pumping by year:': 'Bombeo medido por año:', 'Metered pumping:': 'Bombeo medido:',
  'Pumped in the latest complete year': 'Bombeado en el último año completo', 'Pumped in the latest complete year:': 'Bombeado en el último año completo:', 'Pumping change': 'Cambio en el bombeo',
  'Pumping change:': 'Cambio en el bombeo:', 'Pumping data checks': 'Revisión de los datos de bombeo', 'Pumping compared with the state': 'Bombeo comparado con el estado',
  'Pumping compared with the state:': 'Bombeo comparado con el estado:', 'Pumping (CSV)': 'Bombeo (CSV)', 'Each system\'s pumping (CSV)': 'Bombeo de cada sistema (CSV)', 'Yearly figures (CSV)': 'Cifras anuales (CSV)',
  'Checks (CSV)': 'Revisiones (CSV)', 'As reported (OSE)': 'Según lo reportado (OSE)', 'Amount': 'Cantidad', 'Latest year': 'Último año', 'Latest year:': 'Último año:', 'Implausible pumping rate': 'Tasa de bombeo imposible',
  'Compare pumping between systems': 'Comparar el bombeo entre sistemas', 'Choose systems to compare': 'Elija sistemas para comparar', 'Clear the chosen systems': 'Quitar los sistemas elegidos',
  'Other system, not in the list': 'Otro sistema, que no está en la lista', 'Comparison PNG': 'Comparación PNG', 'Earlier': 'Anterior', 'Later': 'Posterior', 'Change': 'Cambio', 'Change:': 'Cambio:', 'Difference': 'Diferencia',
  'Change in total': 'Cambio en el total', 'Median system change': 'Cambio mediano por sistema', 'Metered systems': 'Sistemas con medidor',
  // summary
  'Summary of the systems listed': 'Resumen de los sistemas de la lista', 'The systems now': 'Los sistemas ahora', 'The systems now:': 'Los sistemas ahora:', 'Group by': 'Agrupar por',
  'Water levels over time, by well depth': 'Niveles de agua a lo largo del tiempo, por profundidad del pozo', 'Water levels over time, by well depth:': 'Niveles de agua a lo largo del tiempo, por profundidad del pozo:',
  'Depth groups at': 'Grupos de profundidad en', 'Each well': 'Cada pozo', 'Each well (CSV)': 'Cada pozo (CSV)', 'leave out jumps': 'dejar fuera saltos', 'Compare two periods': 'Comparar dos periodos',
  'Compare two periods:': 'Comparar dos periodos:', 'Median change, ft (+ = rising)': 'Cambio mediano, pies (+ = subiendo)', 'Median rate, ft/yr (+ = rising)': 'Tasa mediana, pies/año (+ = subiendo)',
  'Metered pumping: the same periods': 'Bombeo medido: los mismos periodos', 'Only complete records': 'Solo registros completos', 'only complete records': 'solo registros completos',
  'Only systems reporting every year': 'Solo sistemas que reportan cada año', 'only systems reporting every year': 'solo sistemas que reportan cada año', 'Water levels measured': 'Niveles de agua medidos',
  // legend and map
  'Legend and layers': 'Leyenda y capas', 'Map layers': 'Capas del mapa', 'circle size = people served': 'tamaño del círculo = personas atendidas', 'A supply well is measured': 'Se mide un pozo de suministro',
  'Topographic': 'Topográfico', 'Imagery': 'Imágenes', 'Light gray': 'Gris claro', 'All systems on the map:': 'Todos los sistemas en el mapa:',
  // help headings and inline bold terms that appear as separate pieces
  'Terms used': 'Términos usados', 'Using the page': 'Uso de la página', 'Updating': 'Actualización', 'Data:': 'Datos:',
  'Install app': 'Instalar aplicación', 'Add to Home Screen': 'Agregar a pantalla de inicio', 'Add to Home screen': 'Agregar a la pantalla principal',
};
// labels with numbers: [pattern, Spanish] (applied to a whole label, or to each part of a label joined by " · ")
window.SWS_ES.re = [
  [/^([\d,]+) people$/, '$1 personas'], [/^([\d,]+) people served$/, '$1 personas atendidas'], [/^([\d,]+) systems?$/, '$1 sistemas'], [/^([\d,]+) supply wells?$/, '$1 pozos de suministro'],
  [/^([\d,]+) wells?$/, '$1 pozos'], [/^([\d,.]+) mi$/, '$1 mi'], [/^nearby,? ([\d.]+ mi)$/, 'cercano, $1'], [/^nearby ([\d.]+ mi)$/, 'cercano $1'],
  [/^([\d,]+) of ([\d,]+) added$/, '$1 de $2 agregados'], [/^\+ Add all ([\d,]+)$/, '+ Agregar todos ($1)'], [/^([\d,]+) areas: systems in any of them$/, '$1 áreas: sistemas en cualquiera de ellas'],
  [/^Loading ([\d,]+) added wells?…$/, 'Cargando $1 pozos agregados…'], [/^([\d,]+) wells? ha(?:s|ve) no readings in the years shown$/, '$1 pozos sin lecturas en los años mostrados'],
  [/^([\d,]+) wells? ha(?:s|ve) no readings that pass the reading filter$/, '$1 pozos sin lecturas que pasen el filtro de lecturas'],
  [/^([\d,]+) wells? ha(?:s|ve) readings that could not be loaded$/, '$1 pozos con lecturas que no se pudieron cargar'],
  [/^Trend ([\d–]+): rising ([\d.]+) ft\/yr$/, 'Tendencia $1: subiendo $2 pies/año'], [/^Trend ([\d–]+): falling ([\d.]+) ft\/yr$/, 'Tendencia $1: bajando $2 pies/año'],
  [/^Bottom of well ([\d,]+) ft$/, 'Fondo del pozo $1 pies'], [/^Watch: within (\d+)% of the well depth$/, 'Vigilancia: dentro del $1% de la profundidad del pozo'],
  [/^Warning: within (\d+)% of the well depth$/, 'Advertencia: dentro del $1% de la profundidad del pozo'], [/^Critical: within (\d+)% of the well depth$/, 'Crítico: dentro del $1% de la profundidad del pozo'],
  [/^([\d,]+) ft deep$/, '$1 pies de profundidad'], [/^([\d.,]+) ft deeper$/, '$1 pies más profundo'], [/^([\d,]+) readings$/, '$1 lecturas'], [/^([\d,]+) years$/, '$1 años'],
  [/^(\d+) years of readings$/, '$1 años de lecturas'], [/^latest reading (.+)$/, 'última lectura $1'], [/^within 5 m$/, 'a menos de 5 m'], [/^D(\d) (.+)$/, null],
  [/^([\d,]+) metered systems, nearest first$/, '$1 sistemas con medidor, los más cercanos primero'], [/^\(([\d,]+) metered systems, nearest first\)$/, '($1 sistemas con medidor, los más cercanos primero)'],
  [/^Systems \((\d+)\)$/, 'Sistemas ($1)'], [/^Data \((\d+)\)$/, 'Datos ($1)'], [/^([\d,]+) public water systems$/, '$1 sistemas públicos de agua'],
  [/^data (\d{4}-\d\d-\d\d)$/, 'datos $1'], [/^meters through (\d{4})$/, 'medidores hasta $1'], [/^(\d+) years$/, '$1 años'],
].filter(([, to]) => to != null);
// second batch: passages shown by default, and labels that repeat across the lists
Object.assign(window.SWS_ES.t, {
  'Where to look. Choose as many areas as you like, of any kind: each one is added, and the list and the map show the systems in any of them. ✓ marks a chosen county or watershed; choose it again to remove it.':
    'Dónde buscar. Elija todas las áreas que quiera, de cualquier tipo: cada una se agrega, y la lista y el mapa muestran los sistemas que estén en cualquiera de ellas. ✓ marca un condado o cuenca elegidos; elíjalo otra vez para quitarlo.',
  'KML, KMZ, GeoJSON, a shapefile (the .zip, or the .shp and .prj together), CSV (longitude and latitude columns, or a WKT column), WKT or GPX. Longitude/latitude, UTM or NM State Plane.':
    'KML, KMZ, GeoJSON, un shapefile (el .zip, o el .shp y el .prj juntos), CSV (columnas de longitud y latitud, o una columna WKT), WKT o GPX. Longitud/latitud, UTM o NM State Plane.',
  'Counties and watersheds are matched by where the system\'s supply wells are, not by the county NMED lists.': 'Los condados y cuencas se asignan según dónde están los pozos de suministro del sistema, no según el condado que anota NMED.',
  'What to list: which systems, by name, kind, size, monitoring, drought and pumping. Combines with the Area Filter.': 'Qué enumerar: qué sistemas, por nombre, clase, tamaño, monitoreo, sequía y bombeo. Se combina con el Filtro de área.',
  'Pick one in the list or on the map; its overview, water levels, precipitation and pumping open in the tabs below.': 'Elija uno en la lista o en el mapa; su panorama, niveles de agua, precipitación y bombeo se abren en las pestañas de abajo.',
  'Hover a type for what it means; Help lists them all.': 'Pase el ratón sobre un tipo para ver qué significa; la Ayuda los enumera todos.',
  'How to read this, how it\'s made, and its limits': 'Cómo leer esto, cómo se hace y sus límites',
  'Only mutual domestic and water users associations': 'Solo asociaciones mutuas domésticas y de usuarios de agua',
  'Choices you make here (accepting a nearby record, rejecting a match, intake depths, triggers) are kept in this browser;': 'Las decisiones que tome aquí (aceptar un registro cercano, rechazar una asociación, profundidades de toma, umbrales) se guardan en este navegador;',
  'A well counts as monitoring a system when it is one of its supply wells, or close to them and in the same aquifer (the same geologic unit where it\'s recorded, else a similar depth), and has a recent reading:':
    'Un pozo cuenta como monitoreo de un sistema cuando es uno de sus pozos de suministro, o está cerca de ellos y en el mismo acuífero (la misma unidad geológica donde esté registrada; si no, una profundidad parecida), y tiene una lectura reciente:',
  'Statewide, whatever is chosen in the left panel. Each strip shows all metered small and very small community systems in New Mexico: the line spans the middle 80%, the box the middle half, the tick the median; the dot is this system.':
    'Todo el estado, sin importar lo elegido en el panel izquierdo. Cada franja muestra todos los sistemas comunitarios pequeños y muy pequeños con medidor de Nuevo México: la línea abarca el 80% central, la caja la mitad central, la marca la mediana; el punto es este sistema.',
  'What is checked and what is left out': 'Qué se revisa y qué se deja fuera', 'Why group by depth:': 'Por qué agrupar por profundidad:',
  'Water level against precipitation (standardized)': 'Nivel del agua frente a la precipitación (estandarizados)', 'Yearly precipitation at the system (PRISM, 4 km)': 'Precipitación anual en el sistema (PRISM, 4 km)',
  'Water levels: each well\'s change between the periods, by well depth': 'Niveles de agua: el cambio de cada pozo entre los periodos, por profundidad del pozo',
  'Water above the bottom of the well (USGS-NWIS):': 'Agua sobre el fondo del pozo (USGS-NWIS):', 'monitoring: water levels are measured in one of its supply wells': 'monitoreo: se mide el nivel del agua en uno de sus pozos de suministro',
  'the latest three years against the three before, as in the list.': 'los últimos tres años contra los tres anteriores, como en la lista.',
  'the latest three years against the three before (or two against two), as in the list.': 'los últimos tres años contra los tres anteriores (o dos contra dos), como en la lista.',
  'there goes back to all of New Mexico.': 'ahí regresa a todo Nuevo México.', 'lists the matches for every system listed.': 'enumera las asociaciones de todos los sistemas de la lista.',
  'is ticked.': 'está marcado.', '(by name)': '(por nombre)', '(checked live, a few systems at a time)': '(revisado en vivo, unos cuantos sistemas a la vez)',
  'acre-feet; it grows with the system\'s size.': 'acre-pies; crece con el tamaño del sistema.', 'The drought indicator is the current': 'El indicador de sequía es el actual',
  'Summarizing the': 'Resumiendo los', 'The metered systems listed, grouped as in': 'Los sistemas con medidor de la lista, agrupados como en', 'The yearly values are stored with the tool (': 'Los valores anuales se guardan con la herramienta (',
  'In the chart each dot is a well (spread sideways only to be seen);': 'En la gráfica cada punto es un pozo (separados a los lados solo para que se vean);',
  'depth(well, year) = well\'s own level + year\'s change': 'profundidad(pozo, año) = nivel propio del pozo + cambio del año',
  'people served': 'personas atendidas', 'small system': 'sistema pequeño', 'very small system': 'sistema muy pequeño', 'medium system': 'sistema mediano', 'large system': 'sistema grande', 'very large system': 'sistema muy grande',
  'All small and very small community systems (up to 3,300 people)': 'Todos los sistemas comunitarios pequeños y muy pequeños (hasta 3,300 personas)',
  'Very large community systems only (over 100,000 people)': 'Solo sistemas comunitarios muy grandes (más de 100,000 personas)',
  'depth unknown, not counted': 'profundidad desconocida, no cuenta', 'too few readings for a status': 'muy pocas lecturas para un estado', 'located by PLSS section': 'ubicado por sección PLSS',
  'surface water': 'agua superficial', 'permanent': 'permanente', 'emergency': 'emergencia', 'seasonal': 'estacional', 'interim': 'provisional', 'no': 'no', 'yes': 'sí',
  'Santa Fe Group': 'Santa Fe Group',
});
window.SWS_ES.re.push(
  [/^drilled (\d{4})$/, 'perforado en $1'], [/^([\d,.]+) AF in (\d{4})$/, '$1 acre-pies en $2'], [/^last metered in (\d{4})$/, 'último año con medidor: $1'],
  [/^Flagged meter readings \((\d+)\)$/, 'Lecturas de medidor marcadas ($1)'], [/^Systems up over (\d+)%$/, 'Sistemas con aumento de más del $1%'], [/^a well within ([\d.]+) mi$/, 'un pozo a menos de $1 mi'],
  [/^Level now: ([\d,]+) of ([\d,]+) checked…$/, 'Nivel ahora: $1 de $2 revisados…'], [/^Drought Monitor: none this week \(map of ([\d-]+)\)$/, 'Monitor de Sequía: ninguna esta semana (mapa del $1)'],
  [/^(\d+) flagged meter readings since (\d{4})$/, '$1 lecturas de medidor marcadas desde $2'], [/^since (\d{4}) \(([\d,]+) wells\)$/, 'desde $1 ($2 pozos)'],
  [/^Tick wells to draw them on the chart with the one chosen above: its supply wells and the wells within ([\d.]+) mi\. The status and triggers stay with the chosen well; added wells are for comparison, in their own colours, with the same reading filter\.$/,
    'Marque pozos para dibujarlos en la gráfica junto con el elegido arriba: sus pozos de suministro y los pozos a menos de $1 mi. El estado y los umbrales se quedan con el pozo elegido; los pozos agregados son para comparar, en sus propios colores, con el mismo filtro de lecturas.'],
  [/^([\d,]+) added wells? drawn( \(their colours are shown in the list above; the legend names only the chosen well when more than (\d+) are added\))?\. The status is for (.+); added wells are for comparison\.$/,
    (m, n, many, k, w) => `${n} pozos agregados dibujados${many ? ` (sus colores se muestran en la lista de arriba; con más de ${k} agregados, la leyenda solo nombra el pozo elegido)` : ''}. El estado es del pozo ${w}; los pozos agregados son para comparar.`],
  [/^Of the ([\d,]+) metered systems listed:$/, 'De los $1 sistemas con medidor de la lista:'],
);
Object.assign(window.SWS_ES.t, {
  'public water systems': 'sistemas públicos de agua', 'systems': 'sistemas', 'pumped in': 'bombeado en',
  'the latest complete metered year over NMED\'s population.': 'el último año completo con medidor entre la población de NMED.',
  'the latest complete metered year, over NMED\'s population served.': 'el último año completo con medidor, entre la población atendida según NMED.',
  'reported on every meter in every year of both periods;': 'reportaron en cada medidor en cada año de ambos periodos;',
  ': systems with metered pumping on any matched OSE record;': ': sistemas con bombeo medido en algún registro de la OSE asociado;',
  '(falling). The grey dashed line is all the wells together.': '(bajando). La línea gris punteada son todos los pozos juntos.',
});
window.SWS_ES.re.push(
  [/^Drought Monitor, (.+):$/, 'Monitor de Sequía, $1:'], [/^(.+), week of (\d{4}-\d\d-\d\d):$/, '$1, semana del $2:'], [/^pumped in (\d{4})$/, 'bombeado en $1'],
  [/^([\d,.]+) gal\/person\/day \(metered wells only\)$/, '$1 gal/persona/día (solo pozos con medidor)'], [/^([\d,.]+) gal\/person\/day$/, '$1 gal/persona/día'],
  [/^unusual total: (\d{4}) \(about 1\/(\d+) of the usual\)$/, 'total inusual: $1 (cerca de 1/$2 de lo usual)'], [/^unusual total: (\d{4}) \(about (\d+)x the usual\)$/, 'total inusual: $1 (cerca de $2 veces lo usual)'],
  [/^systems with metered pumping \((\d+) reporting in (\d{4})\);$/, 'sistemas con bombeo medido ($1 reportaron en $2);'], [/^AF in (\d{4}) \((\d{4}) is partial and left out\)\.$/, 'acre-pies en $1 ($2 es parcial y se deja fuera).'],
  [/^OSE's totals corrected for (.+)$/, 'totales de la OSE corregidos para $1'], [/^([\d,.]+) gal\/person\/day is implausibly low \(not every supply well is metered\)$/, '$1 gal/persona/día es imposiblemente bajo (no todos los pozos de suministro tienen medidor)'],
);
// a label with a separator at an end ("systems ·") is matched without it
(() => { const re = window.SWS_ES.re; re.push([/^(.+?) ·$/, (m, a) => { const t = window.SWS_ES.t[a]; return t != null ? t + ' ·' : m; }], [/^· (.+)$/, (m, a) => { const t = window.SWS_ES.t[a]; return t != null ? '· ' + t : m; }]); })();
Object.assign(window.SWS_ES.t, {'Side by side': 'Lado a lado', 'Layout': 'Disposición', 'The map takes the width': 'El mapa ocupa el ancho', 'The data panel takes the width': 'El panel de datos ocupa el ancho',
  'The map and the data panel side by side': 'El mapa y el panel de datos lado a lado'});
