import type { Lang } from '../../i18n';
import workbook from './special-hours-examples.json';

type Guide = Pick<typeof workbook, 'notice'|'updates'|'headers'|'days'|'errors'> & {
  groups: [string,string,string,string][];
};

const es:Guide={
  notice:'Un cambio semanal reemplaza la semana completa. Una fecha especial reemplaza todos los turnos de ese día. Incluye los turnos que quieras conservar.',
  days:['Lunes','Martes','Miércoles','Jueves','Viernes','Sábado','Domingo'],
  headers:['Nombre de la marca','ID de marca','Shop ID','Nombre de la tienda','Fecha o día de inicio','Fecha o día de fin','Horario de apertura','Horario adicional (opcional)'],
  groups:[
    ['Horario semanal','Una tienda de lunes a domingo','Selecciona el día de inicio en la columna F y el de fin en la G. La tienda tiene dos turnos entre semana, abre menos horas el sábado y cierra el domingo.','Para un solo día, deja la columna G en blanco. La tienda debe abrir al menos un día a la semana.'],
    ['Excepciones','Una marca con una excepción por tienda','ALL define la semana de North Market. Central usa ese horario de lunes a sábado y también abre el domingo.','En los días indicados, el horario de la tienda tiene prioridad. Los demás días se toman de la marca en el mismo archivo.'],
    ['30 días','Un mes con excepciones','North Market usa una fila para los 30 días de junio. Central cierra el 15 y abre en dos turnos el 20.','Central conserva el horario de la marca los demás días. El orden de las filas no afecta la prioridad.'],
    ['Una tienda','Un día, un periodo o un cierre','Indica el Shop ID. Los nombres de tienda y marca son opcionales y deben coincidir con el catálogo. No change omite la fila.','Deja la columna G en blanco para un solo día. La última fila se omite porque no tiene cambios. Para cerrar la tienda escribe Closed.'],
    ['Marcas completas','Varias marcas en un archivo','Escribe ALL para incluir todas las tiendas integradas o en línea de una marca. Indica Brand Name, Brand ID o ambos.','Si hay marcas con el mismo nombre, usa Brand ID. Park abre el 3 de agosto aunque cierran las demás tiendas de North Market.'],
    ['Dos turnos','Varios turnos en un día','Escribe el primer turno en la columna H y los demás en la I. Separa los turnos adicionales con comas. Central cierra de 13:00 a 15:00.','Los turnos se repiten cada día del periodo, incluidos los fines de semana. Usa una sola fila por tienda y día.'],
    ['Turno nocturno','Medianoche y tiendas de 24 horas','Divide el turno a medianoche. Las dos primeras filas cubren desde las 20:00 del 1 de octubre hasta las 02:00 del 2 de octubre.','Usa 24:00 para terminar y 00:00 para iniciar el siguiente día. Incluye los demás turnos del mismo día en la misma fila.'],
    ['Festivos','Festivos y fin de año','Usa una fila para cada festivo con horario distinto. Los días intermedios conservan su horario habitual.','Una tienda puede cambiar parte de un periodo. Central abre menos horas el 31 de diciembre y sigue el horario de la marca el 1 de enero.'],
    ['Periodos','Fechas seguidas, intervalos y años bisiestos','El periodo incluye las fechas de las columnas F y G. Usa otra fila para cambiar el horario, saltar días o indicar un fin de semana por separado.','El último periodo incluye el 29 de febrero. Un fin de semana con fechas específicas no se repite automáticamente.'],
  ],
  updates:[
    ['Fechas especiales','Si el 20 de junio había dos turnos de 08:00 a 13:00 y de 15:00 a 20:00, enviar únicamente 09:00-14:00 elimina el segundo turno.'],
    ['Conservar dos turnos','Para modificar solo el primer turno, envía 09:00-14:00 y 15:00-20:00 juntos.'],
    ['Horario permanente','Completa la semana, incluidos los días de cierre. Las excepciones por tienda pueden heredar los demás días de la fila ALL del mismo archivo.'],
    ['Prioridad','Para el mismo día, la tienda tiene prioridad sobre ALL. Evita repetir días o cruzar periodos de la misma tienda o marca.'],
  ],
  errors:[
    ['Faltan días','Cubre de lunes a domingo. Una tienda puede heredar días de una fila ALL de la misma marca.'],
    ['Días y fechas mezclados','Usa dos días de la semana o dos fechas. Escríbelos en filas distintas si necesitas ambos tipos de horario.'],
    ['Falta el Shop ID','Usa un ID de 19 dígitos o ALL para toda la marca. Dejarlo vacío nunca selecciona todas las tiendas.'],
    ['Shop ID inexistente','Tequila omite las filas con un Shop ID de 19 dígitos que no aparece en el catálogo. Revisa las celdas omitidas. Puedes continuar con las tiendas válidas.'],
    ['ID redondeado','Pega los IDs como texto. Si Excel ya redondeó un ID, cópialo de nuevo desde Tequila.'],
    ['Marcas con el mismo nombre','Usa Brand ID y deja Store Name vacío en las filas ALL.'],
    ['Nombre incorrecto','Usa los nombres del catálogo o deja vacíos los nombres opcionales. Verifica que la tienda pertenezca a la marca.'],
    ['Tienda no disponible','Usa una marca asignada con integración activa. Verifica el estado de la tienda y tus permisos.'],
    ['Fecha inválida','Usa una fecha de Excel o el formato AAAA-MM-DD. Revisa el año. Hoy se calcula con la hora de Ciudad de México.'],
    ['Periodo invertido','La fecha de fin (G) debe ser igual o posterior a la de inicio (F). Para un solo día, deja G en blanco.'],
    ['Fechas superpuestas','Evita cruzar dos periodos de la misma tienda o dos periodos ALL de la misma marca. Una tienda sí puede ser excepción de ALL.'],
    ['Turnos superpuestos','08:00-13:00 y 12:00-18:00 se cruzan. Para una hora de descanso usa 08:00-13:00 y 14:00-18:00.'],
    ['Turno nocturno','Divide 20:00-02:00 en 20:00-24:00 y 00:00-02:00 del día siguiente.'],
    ['Cierre o fila vacía','Usa Closed para indicar el cierre. No change omite la fila. Deja las filas que no uses completamente vacías.'],
    ['Columnas extra','Conserva los ocho encabezados en la fila 7. Haz cambios únicamente en la pestaña Hours. Pega los valores sin fórmulas.'],
    ['Archivos grandes','Divide por marca si hace falta. El límite es de 5 MB, 20,000 filas, 20,000 tiendas, 366 fechas por tienda y 100,000 periodos resultantes.'],
  ],
};

const zh:Guide={
  notice:'更新每周营业时间会替换整周的安排。更新特殊日期会替换该日的所有时段。请填写所有要保留的时段。',
  days:['星期一','星期二','星期三','星期四','星期五','星期六','星期日'],
  headers:['品牌名称','品牌 ID','门店 ID','门店名称','开始日期或星期几','结束日期或星期几','营业时间','其他营业时段（可选）'],
  groups:[
    ['每周营业时间','单店周一至周日安排','在 F 列选择开始的星期几，在 G 列选择结束的星期几。该店工作日分两段营业，周六缩短营业时间，周日休息。','只填一天时请将 G 列留空。门店每周至少营业一天。'],
    ['门店例外','品牌统一安排与单店例外','ALL 设置 North Market 的一周安排。Central 周一至周六按品牌时间营业，周日也营业。','指定日期以门店安排为准，其他日期沿用本文件中的品牌安排。'],
    ['30 天','一个月的安排与例外','North Market 用一行设置 6 月全部 30 天。Central 在 15 日休息，20 日分两段营业。','Central 在其他日期沿用品牌安排。门店例外优先，与行的先后顺序无关。'],
    ['单店','单日、连续多日或休息日','填写 Shop ID。品牌名和店名可不填，填写时必须与目录一致。No change 表示跳过此行。','G 列留空表示一天。最后一行没有更改，会被跳过。休息日请填 Closed。'],
    ['整个品牌','一个文件设置多个品牌','在 Shop ID 填写 ALL，可选中该品牌的所有已集成或在线门店。填写 Brand Name 或 Brand ID，也可以都填。','品牌重名时使用 Brand ID。8 月 3 日其他 North Market 门店休息，Park 正常营业。'],
    ['分段营业','同一天的多个时段','第一个营业时段填在 H 列，其他时段填在 I 列。多个额外时段用英文逗号分隔。Central 在 13:00 至 15:00 休息。','这些时段适用于范围内的每一天，包括周末。同一门店同一天只填一行。'],
    ['跨夜营业','午夜和全天营业','以午夜为界拆分跨夜时段。前两行让 Central 从 10 月 1 日 20:00 营业至 10 月 2 日 02:00。','前一天以 24:00 结束，次日从 00:00 开始。同一天的其他时段也应填在同一行。'],
    ['节假日','节假日与年末营业时间','不同节假日的营业时间不同时分行填写。未列出的中间日期保持原有安排。','门店可以覆盖品牌时段中的部分日期。Central 在 12 月 31 日缩短营业时间，1 月 1 日按品牌时间营业。'],
    ['日期范围','连续日期、间隔和闰年','日期范围包含 F 列的开始日期和 G 列的结束日期。另起一行可更换营业时间、跳过部分日期或单独安排周末。','最后一段包含 2 月 29 日。指定日期的周末安排不会自动重复。'],
  ],
  updates:[
    ['特殊日期','若 6 月 20 日原有 08:00-13:00 和 15:00-20:00 两个时段，只提交 09:00-14:00 将删除下午时段。'],
    ['保留两个时段','要保留下午时段，请同时提交 09:00-14:00 和 15:00-20:00。'],
    ['每周安排','请填写完整一周，包括休息日。单店例外的其他日期可沿用本文件中 ALL 行的设置。'],
    ['文件内的优先顺序','同一天以单店设置为准。请勿为同一门店或品牌重复填写星期几或使用重叠日期。'],
  ],
  errors:[
    ['缺少星期几','请覆盖周一至周日。单店例外可以沿用本文件中同品牌 ALL 行的其他日期。'],
    ['混用日期和星期几','每行只填星期几或只填具体日期，两种类型请分行填写。'],
    ['缺少门店 ID','单店填 19 位 Shop ID，整个品牌填 ALL。留空不会选中全部门店。'],
    ['找不到门店 ID','Tequila 将跳过目录中不存在的 19 位门店 ID。请在预览中核对跳过的单元格，其他有效门店仍可更新。'],
    ['ID 被四舍五入','粘贴前将单元格设为文本格式。若精度已丢失，请从 Tequila 重新复制。'],
    ['品牌重名','用 Brand ID 区分同名品牌。ALL 行的 Store Name 请留空。'],
    ['名称不匹配','使用目录中的准确名称，或清空可选名称。请检查门店是否属于所选品牌。'],
    ['门店不可用','使用分配给你且已启用集成的品牌。检查门店状态和你的权限。'],
    ['日期无效','填写 Excel 日期或 YYYY-MM-DD 格式的日期。检查年份。当前日期按墨西哥城时间计算。'],
    ['日期颠倒','结束日期（G 列）不得早于开始日期（F 列）。只安排一天时将 G 列留空。'],
    ['日期重叠','同一门店的两个日期范围或同一品牌的两个 ALL 范围不能重叠。单店例外可以覆盖 ALL。'],
    ['时段重叠','08:00-13:00 和 12:00-18:00 重叠。若需休息一小时，请改为 08:00-13:00 和 14:00-18:00。'],
    ['跨夜时段','将 20:00-02:00 拆为当天 20:00-24:00 和次日 00:00-02:00。'],
    ['休息或空行','休息日填 Closed。No change 表示跳过。未使用的行全部留空。'],
    ['额外列','保留第 7 行的八个列标题。只在 Hours 工作表中填写，请粘贴数值，避免使用公式。'],
    ['大文件','必要时按品牌拆分。上限为 5 MB、20,000 行、20,000 家门店、每店 366 个日期及总计 100,000 个时段。'],
  ],
};

export function hoursGuide(lang:Lang):typeof workbook {
  if(lang==='en')return workbook;
  const data=lang==='es'?es:zh;
  return {...workbook,...data,groups:workbook.groups.map((g,i)=>{
    const [label,title,tip,note]=data.groups[i];
    return {...g,label,title,tip,note};
  })};
}
