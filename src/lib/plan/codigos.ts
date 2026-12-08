/**
 * El proceso de preparación de suelo se llamó «APS» en campo y «AP» en AGL (que manda). La dirección /plan/APS y su permiso no
 * cambian; al buscar el proceso se aceptan los dos códigos.
 */
export const codigosDeProceso = (codigo: string): string[] => (codigo === 'APS' || codigo === 'AP' ? ['AP', 'APS'] : [codigo])
