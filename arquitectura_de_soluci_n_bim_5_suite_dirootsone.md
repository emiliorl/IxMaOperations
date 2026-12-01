# Plan de Resolución BIM-5: Configuración de Láminas Multivista y Replicación de Plantillas

> Revisado contra la documentación oficial de DiRootsOne (ViewManager – Views, SheetGen – Sheet List, ViewAligner). Los puntos marcados con ⚠️ **no están confirmados** en esas tres páginas y deben validarse en Revit o en la documentación indicada.

## 1. Descripción del Problema (BIM-5)

En la documentación arquitectónica de edificios multinivel, configurar **15 a 16 colecciones de planos especializados** (albañilería, impermeabilización, barandales, acabados, carpintería, etc.) a lo largo de múltiples niveles es un cuello de botella importante en la producción.

Tradicionalmente los dibujantes deben:

1. Duplicar vistas base (*machotes*) para cada nivel y disciplina.
2. Renombrar las vistas según el estándar del proyecto y asignar **Plantillas de Vista** (*View Templates*).
3. Crear láminas (*sheets*), cargar cajetines y colocar vistas, tablas (*schedules*) y leyendas una por una.
4. Alinear manualmente las ventanas gráficas (*viewports*) para que las plantas queden en las mismas coordenadas de un nivel a otro.

## 2. Solución: Flujo de 3 Pasos con DiRootsOne

```
┌─────────────────────────────┐   ┌─────────────────────────────┐   ┌─────────────────────────────┐
│    1. ViewManager           │ ▶ │     2. SheetGen             │ ▶ │    3. ViewAligner           │
│ • Duplica vistas (3 modos)  │   │ • Parte de 1 lámina plantilla│   │ • 1 vista fuente como       │
│ • Rename / Build Name       │   │ • Crea láminas en lote      │   │   referencia                │
│ • Import/Export Excel       │   │ • Edita Nº/Nombre por Excel │   │ • Viewport o Model Coords   │
│ • V/S Sets                  │   │ • Duplica láminas/vistas    │   │ • Scope Box y View Titles   │
└─────────────────────────────┘   └─────────────────────────────┘   └─────────────────────────────┘
```

## 3. Desglose por Herramienta

### Paso 1: ViewManager (Duplicación y Estandarización de Vistas)

Administra las vistas existentes del proyecto (más Plantillas de Vista y View Range) en una sola ventana.

**Duplicación** (individual con clic derecho, o en lote desde *Batch Actions*). Tres modos:

| Modo | Resultado |
| :--- | :--- |
| **Duplicate** | Copia la vista sin detalles. |
| **Duplicate with Detailing** | Copia la vista con toda la geometría de detalle y anotaciones. |
| **Duplicate as a Dependent** | Vista dependiente: se mantiene sincronizada con la vista principal y con las demás dependientes (escala, anotaciones, etc.). |

**Nomenclatura y edición:**

* **Rename** (lote): prefijo, sufijo y buscar/reemplazar.
* **Build Name** (lote): construye el nombre con *Default Field Separator*, *Custom Field*, *Custom Separator* y parámetros agregables/quitables.
* **Columnas de parámetros**: clic derecho bajo el encabezado para mostrar parámetros adicionales.
* **Import/Export Excel**: se exporta la lista de vistas, se edita y se reimporta para actualizarlas. El mismo Excel puede reutilizarse como plantilla en otro proyecto.
* **V/S Sets**: se agrupan vistas en conjuntos nombrados (*New Set*) y luego se filtran (*Filter by V/S Sets*). Útil para separar las 15–16 colecciones.
* **Clear all Modifications**: revierte las ediciones de nombres/números hechas en la tabla (no las ya aplicadas).

**Pestañas adicionales de ViewManager** (revisadas):

* **View Templates:** editar, duplicar y eliminar plantillas (individual o en lote); *Rename* y *Build Name* sobre plantillas; filtros por disciplina y tipo de vista, *Hide Unchecked* y *Has Associated Views*.
* **Template Transfer:** copia propiedades (escala, V/G Overrides, filtros, Revit Links) de una plantilla origen a una o varias plantillas destino. Modo de filtros: *Add only new*, *Add and overwrite* (por defecto) o *Replace all filters* (⚠️ elimina los filtros del destino que no estén en el origen). Sirve para mantener consistentes las plantillas de las 15–16 colecciones.
* **View Range:** edición individual o por lote (*Batch View Range Change*) de Top, Cut Plane, Bottom y View Depth con sus offsets; no aplica valores que violen las reglas de Revit y muestra una advertencia.

**Asignación masiva de View Templates a vistas:** ❌ **la documentación revisada no la describe** (ni *Views*, ni *View Templates*, ni *Template Transfer*; ninguna de estas páginas menciona Excel para plantillas). Lo único documentado es que se pueden mostrar columnas de parámetros (clic derecho bajo el encabezado) y que el Excel exportado de la lista de vistas se reimporta para actualizarlas. Es probable que *View Template* sea editable como columna de parámetro, pero **debe validarse en Revit**. Alternativa nativa de Revit que sí es segura: asignarla a las vistas seleccionadas desde la paleta de propiedades o con *Apply Template Properties*. Otra opción: dejar la plantilla ya aplicada en el machote y usar *Duplicate* (la copia conserva la plantilla de la vista original, comportamiento estándar de Revit, no documentado por DiRoots).

**Nota:** la documentación no detalla si el buscar/reemplazar distingue mayúsculas ni el orden de aplicación de prefijo/sufijo; probar en un par de vistas antes de aplicar en lote. No documenta numeración secuencial en *Rename*.

* **Referencia:** [ViewManager – Views](https://docs.dirootsone.diroots.com/docs/pages/ViewManager/VM-Views.html)

### Paso 2: SheetGen (Creación Masiva de Láminas)

**Requisito clave:** debe existir **al menos una lámina ya armada que sirva de plantilla** (cajetín + vistas colocadas como se desea). Las nuevas láminas heredan su disposición.

**Crear láminas** (botón *New Sheet* o clic derecho → *Create Sheets from Template*):

* **From Sheet Template:** *Number of Sheets*, *Populate View from template* (misma colocación de vistas), *Keep Legends*, *Keep Schedules*.
* **From Placeholder Sheets (pestaña solo para usuarios premium):** convierte láminas *placeholder* en láminas reales, con lámina plantilla, vistas, leyendas y tablas por cada una. ⚠️ Al aplicar, **los placeholders originales se eliminan del proyecto**.
* Las láminas nuevas quedan en etapa (*staging*) y **no existen en Revit hasta pulsar Apply**.

**Duplicar láminas** (individual o en lote): número de copias; *Duplicate Views from sheet* (Duplicate / with Detailing / as Dependent); *Keep Legends*; *Keep Schedules*; *Copy Revisions*; *Copy Title Block Parameter Values*. En duplicado individual existe además *Change Template for copies*.

**Edición masiva de Número y Nombre:**

* **Import/Export Excel:** exportar, editar numeración, nombres y valores de parámetros, **añadir filas para crear láminas nuevas**, e importar. La columna *Sheet Name* tiene un candado que la bloquea contra edición.
* **Rename**, **Build Number** (incluye *Counter*) y **Build Name** (sin *Counter*).
* **V/S Sets** y **Clear Editions** (*Clear all Modifications* y *Clear Staging*; solo borran cambios aún no aplicados).

**Correcciones respecto a la versión anterior:**

* La página documenta **Excel**, no CSV.
* El cajetín **no se elige por fila** en la Sheet List: viene de la lámina plantilla (solo se documenta *Copy Title Block Parameter Values* al duplicar).
* SheetGen **no asigna View Templates** en esta página; se asignan en el Paso 1.
* Con *Populate View from template* las vistas se **copian de la lámina plantilla**. Para asignar vistas específicas a cada lámina se usa la pestaña **View List** (siguiente sección).

**Pestaña View List** (se usa *después* de crear las láminas y organizarlas en V/S Sets; define qué vistas van en cada lámina):

* Botón **View Manager** para traer las vistas del modelo (todas o por tipo). Por defecto oculta las láminas ya existentes; *Show Existing Sheets* las incluye.
* **Agregar vistas:** en la tercera columna, *more options* → *Select* → elegir la vista. Se permiten **varias vistas por lámina**. El panel permite filtrar por tipo de vista y parámetros, y *Hide Placed Views* muestra solo vistas aún no colocadas.
* **Quitar / abrir vista:** *more options* → *Remove* / *Open View*.
* **Import/Export Excel:** exportar la lista de vistas, editar la asignación y reimportar; recomendado cuando hay muchas vistas. Es la vía documentada para el flujo masivo de "lámina ↔ vista" de las 15–16 colecciones.
* **Filtros:** por plantilla de lámina y por V/S Sets.
* **Clear Staging:** borra solo cambios no aplicados.
* ⚠️ Las páginas no documentan opciones de posición de colocación de la vista dentro de la lámina; por eso el Paso 3 (ViewAligner) es necesario.
* ⚠️ Esta pestaña no menciona leyendas ni tablas; esas se conservan desde la lámina plantilla con *Keep Legends* / *Keep Schedules*.

* **Referencias:** [SheetGen – Sheet List](https://docs.dirootsone.diroots.com/docs/pages/SheetGen/SG-Sheet-List.html) · [SheetGen – View list](https://docs.dirootsone.diroots.com/docs/pages/SheetGen/SG-View-list.html)

### Paso 3: ViewAligner (Alineación Espacial)

Copia la posición de una **vista de referencia** a otras vistas ya colocadas en láminas. Soporta plantas, RCP, estructurales, secciones, elevaciones, 3D, leyendas, tablas y vistas de dibujo.

**Flujo:**

1. **Select the Source View:** lámina activa y su primera vista se preseleccionan; se pueden cambiar con dos listas desplegables.
2. **Alignment Options** (cuatro):

   | Opción | Función | Restricción |
   | :--- | :--- | :--- |
   | **Align by Viewport Placement** | Usa la posición del viewport en la lámina. | Todos los tipos de vista. |
   | **Align by Model Coordinates** | Usa coordenadas reales del modelo. | Solo referencia en planta (planta, RCP, estructural); deshabilitada en Revit 2018. Vistas no similares (otra escala u otro tipo) se alinean por *Viewport Placement*. |
   | **Apply Scope Box** | Copia el scope box de la vista de referencia para igualar el recorte. | La referencia debe tener scope box. |
   | **Align View Titles** | Copia estilo, posición y longitud de línea del título de vista. | Revit 2022 o posterior. |

3. **Select Views to Align:** navegador de láminas/vistas con *Filter by V/S Sets*, búsqueda, **Similar Views Only** (mismo tipo y misma escala; las plantas cuentan como un solo tipo; las vistas de dibujo siempre son similares) y **Hide Unchecked**.
4. **Report:** confirma el resultado y lista vistas no alineadas, scope box/títulos no aplicados y vistas alineadas por viewport por no ser similares.

**Correcciones respecto a la versión anterior:**

* Se describe como "bloqueo de coordenadas"; en realidad es una **alineación puntual** (se ejecuta al aplicar), no un bloqueo permanente.
* La alineación por coordenadas del modelo aplica solo a vistas de planta; leyendas y tablas se alinean por *Viewport Placement*.
* ⚠️ La documentación no indica deshacer/rollback; hacer sincronización o respaldo antes de alinear en lote.

* **Límite operativo:** solo opera sobre vistas ya colocadas en láminas, por lo que debe ejecutarse **después** de ViewManager y SheetGen.
* **Referencia:** [ViewAligner](https://docs.dirootsone.diroots.com/docs/pages/ViewAligner/VA-ViewAligner.html)

## 4. Procedimiento Recomendado para BIM-5

1. **Preparar un nivel piloto** completo: vistas con Plantilla de Vista, una lámina con cajetín, vistas, leyendas y tablas.
2. **ViewManager:** duplicar los machotes a todos los niveles (modo según necesidad), nombrar con *Build Name*/*Rename*, asignar plantillas y guardar cada colección como **V/S Set**.
3. **SheetGen:** usar la lámina piloto como plantilla; crear láminas con *Number of Sheets* o Excel (filas nuevas), con *Keep Legends* y *Keep Schedules*; completar numeración con *Build Number*, guardar V/S Sets y pulsar **Apply**. Luego, en **View List**, asignar a cada lámina sus vistas (manual o por Excel) y aplicar de nuevo.
4. **ViewAligner:** fuente = lámina piloto; usar *Model Coordinates* para plantas, *Viewport Placement* para el resto, más *Scope Box* y *View Titles* si aplica; filtrar con *Similar Views Only*; revisar el **Report**.

## 5. Resumen y Referencias

| Subtarea de BIM-5 | Cuello de Botella Manual | Herramienta | Referencia |
| :--- | :--- | :--- | :--- |
| **1. Duplicación y nomenclatura de vistas** | Duplicar machotes por nivel y renombrar | **ViewManager** | [VM-Views](https://docs.dirootsone.diroots.com/docs/pages/ViewManager/VM-Views.html) |
| **2. Creación de láminas** | Crear láminas y colocar vistas/tablas | **SheetGen** | [SG-Sheet-List](https://docs.dirootsone.diroots.com/docs/pages/SheetGen/SG-Sheet-List.html) |
| **3. Alineación en lámina** | Posicionar plantas, leyendas, tablas y títulos | **ViewAligner** | [VA-ViewAligner](https://docs.dirootsone.diroots.com/docs/pages/ViewAligner/VA-ViewAligner.html) |

## 6. Pendientes por Validar

Toda la documentación de ViewManager, SheetGen y ViewAligner relevante ya fue revisada (incluidas Placeholder Sheets, Profile y las guías de usuario, que son solo índices). Lo que sigue **no está documentado en texto** (las columnas del Excel aparecen solo en capturas/GIF) y requiere prueba en Revit:

* Asignación masiva de View Templates a vistas. Solo se confirma que *View Template* es una columna disponible en la tabla de vistas; que sea editable (en tabla o Excel) no está documentado.
* Nombres de columnas del Excel y regla de emparejamiento de filas (sheets, views, placeholders). **Exportar primero un archivo desde el plugin y usarlo como molde.**
* Si View List muestra láminas aún no aplicadas. Planificar dos pasadas: crear y **Apply** las láminas, y después asignar vistas.
* Comportamiento de Rename (mayúsculas, orden prefijo/sufijo) y soporte CSV.
* Duplicación "por nivel": ViewManager no tiene lógica de niveles; se duplica el machote y se asigna el nivel/nombre por parámetro o Excel.
* Deshacer/rollback de ViewAligner.
* Posición inicial de cada vista al colocarla (solo se documenta "mismas ubicaciones" que la lámina plantilla).
* Selección de cajetín al crear láminas (no documentada; se hereda de la lámina plantilla).
* Qué guardan los **perfiles**: la lista oficial indica solo las columnas de parámetros visibles; otra sección menciona "reglas estándar". Verificar en el plugin; no asumir que guardan reglas de Rename/Build Name.
* **Placeholder Sheets es solo para usuarios premium.** Confirmar la licencia antes de basar el flujo en esa pestaña; *From Sheet Template* no tiene esa restricción documentada.
* Las capturas de la documentación pueden corresponder a versiones anteriores de DiRootsOne.

## 7. Recursos y Soporte en Español

* **Interfaz en español:** la suite soporta español dentro de Revit (parámetro `LANG="ES"` en la instalación o ajustes de idioma de la barra de herramientas).
* **Tutoriales en video en español:** la página de tutoriales en español de SheetGen existe pero **no lista videos** (solo invita a enviar contenido). Buscar los videos directamente en el [índice de videos](https://docs.dirootsone.diroots.com/docs/video-tutorials) o en el canal de DiRoots.
* **Capacitación interna:** el manual oficial está solo en inglés; usar este documento como SOP en español para los dibujantes.
