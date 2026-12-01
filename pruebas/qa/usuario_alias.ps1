# QA · «Usuario (AGL)» (sql/174): ficha de Usuarios (validación en vivo, guardar, lista y búsqueda) y entrar con el
# usuario corto. Copia en :3100 con la 174 corrida en DESARROLLO. Usuario QA (rol con Usuarios · editar).
# Deja al usuario QA como estaba (su usuario corto vuelve al valor original).
. "$PSScriptRoot\comun.ps1"
Iniciar-QA -Base http://localhost:3100 -Ancho 412 -Alto 900 -Movil
function ClicEn($js) { JS "(() => { const e = $js; if (!e) return false; e.scrollIntoView({block:'center'}); e.click(); return true })()" }
function ClicHasta($js, $condicion, [int]$veces = 15) { for ($i = 0; $i -lt $veces; $i++) { ClicEn $js | Out-Null; if ((Esperar $condicion 700) -ge 0) { return $true } }; return $false }

$s = Get-Random -Minimum 1000 -Maximum 9999
$corto = "qa.alias$s"
$original = $null
$otro = $null
try {
    $yo = @(Rest "perfiles?id=eq.$($script:QA.id)&select=id,usuario" -Servicio)[0]
    $original = $yo.usuario
    # Otra persona con un usuario corto, para probar «ya lo usa otra persona»
    $otro = @(Rest "perfiles?id=neq.$($script:QA.id)&usuario=is.null&activo=eq.true&select=id&limit=1" -Servicio)[0]
    if ($otro) { Rest "perfiles?id=eq.$($otro.id)" 'Patch' @{ usuario = "qa.ocupado$s" } -Servicio | Out-Null }

    Ir "/admin/usuarios?r=$(Get-Random)"
    $t = Esperar "!!document.querySelector('[data-buscar-usuario]') && !!document.querySelector('[data-usuario]')" 40000
    OK ($t -ge 0) 'Usuarios abre' "$t ms"
    Teclear "document.querySelector('[data-buscar-usuario]')" $script:QA.email
    Start-Sleep 1
    ClicHasta "document.querySelector('[data-usuario]')" "!!document.querySelector('[data-usuario-agl]')" | Out-Null
    OK ((JS "!!document.querySelector('[data-usuario-agl]')") -eq $true) 'La ficha trae el campo «Usuario (AGL)»'

    # La «i» de ayuda no entra en el orden de Tab
    $tab = JS "[...document.querySelectorAll('[role=dialog] [aria-label^=""Qué es""]')].every(e => e.tabIndex === -1)"
    OK ($tab -eq $true) 'La «i» de ayuda tiene tabIndex -1'

    # Formato en vivo
    Teclear "document.querySelector('[data-usuario-agl]')" 'ab'
    $t = Esperar "/Mínimo 3/.test(document.querySelector('[data-usuario-agl]').closest('label').textContent)" 3000
    OK ($t -ge 0) 'Formato: menos de 3 avisa al instante'
    Teclear "document.querySelector('[data-usuario-agl]')" 'pedro estrella'
    $t = Esperar "/espacios/.test(document.querySelector('[data-usuario-agl]').closest('label').textContent)" 3000
    OK ($t -ge 0) 'Formato: con espacio avisa'

    # Ocupado (si hubo otra persona para probar)
    if ($otro) {
        Teclear "document.querySelector('[data-usuario-agl]')" "QA.OCUPADO$s"
        $t = Esperar "/otra persona/.test(document.querySelector('[data-usuario-agl]').closest('label').textContent)" 5000
        OK ($t -ge 0) 'Ocupado (sin importar mayúsculas): «Ya lo usa otra persona»' "$t ms"
        ClicEn "document.querySelector('[data-guardar-usuario]')" | Out-Null
        Start-Sleep 1
        OK ((JS "/ya lo usa otra persona/i.test(document.querySelector('[role=dialog]').textContent)") -eq $true) 'Guardar con un usuario ocupado no se deja'
    }

    # Libre y guardar
    Teclear "document.querySelector('[data-usuario-agl]')" $corto.ToUpper()
    $t = Esperar "!!document.querySelector('[data-usuario-libre]')" 5000
    OK ($t -ge 0) 'Libre: «Disponible»' "$t ms"
    ClicEn "document.querySelector('[data-guardar-usuario]')" | Out-Null
    $t = Esperar "!document.querySelector('[data-guardar-usuario]')" 15000
    OK ($t -ge 0) 'Guarda y cierra la ficha'
    $guardado = @(Rest "perfiles?id=eq.$($script:QA.id)&select=usuario" -Servicio)[0].usuario
    OK ($guardado -eq $corto) 'Se guardó en minúsculas' $guardado

    # Lista y búsqueda por usuario
    Teclear "document.querySelector('[data-buscar-usuario]')" $corto
    $t = Esperar "document.querySelectorAll('[data-usuario]').length >= 1 && !!document.querySelector('[data-usuario-corto]')" 8000
    OK ($t -ge 0) 'Buscar por usuario la encuentra y la fila lo muestra'
    $sw = [int](JS "document.documentElement.scrollWidth")
    OK ($sw -le 414) '412 px: sin desplazamiento lateral' "scrollWidth $sw"
    Captura 'usuario_alias_lista.png'

    # Entrar con el usuario corto (sin sesión)
    CDP 'Network.clearBrowserCookies' | Out-Null
    Ir "/login?r=$(Get-Random)"
    $t = Esperar "!!document.querySelector('[data-login-usuario]')" 20000
    OK ($t -ge 0) 'Login abre con «Correo o usuario»'
    OK ((JS "/Correo o usuario/i.test(document.body.textContent)") -eq $true) 'La etiqueta dice «Correo o usuario»'
    # Contraseña mala → genérico
    Teclear "document.querySelector('[data-login-usuario]')" $corto
    Teclear "document.querySelector('input[type=password]')" 'mala-clave-123'
    ClicEn "document.querySelector('form button[type=submit]')" | Out-Null
    $t = Esperar "/Usuario o contraseña incorrectos/.test(document.body.textContent)" 10000
    OK ($t -ge 0) 'Contraseña mala: «Usuario o contraseña incorrectos»'
    # Usuario que no existe → el mismo mensaje
    Teclear "document.querySelector('[data-login-usuario]')" "noexiste$s"
    ClicEn "document.querySelector('form button[type=submit]')" | Out-Null
    Start-Sleep 2
    OK ((JS "/Usuario o contraseña incorrectos/.test(document.body.textContent)") -eq $true) 'Usuario inexistente: el mismo mensaje'
    # Bien → entra
    Teclear "document.querySelector('[data-login-usuario]')" $corto.ToUpper()
    Teclear "document.querySelector('input[type=password]')" $script:QA.clave
    ClicEn "document.querySelector('form button[type=submit]')" | Out-Null
    $t = Esperar "location.pathname === '/' && !document.querySelector('[data-login-usuario]')" 20000
    OK ($t -ge 0) 'Entra con el usuario corto (mayúsculas no importan)' "$t ms"
    $cookies = (CDP 'Network.getAllCookies').result.cookies | Where-Object { $_.name -like 'sb-*-auth-token*' }
    OK (@($cookies).Count -ge 1) 'Quedó la cookie de sesión de Supabase'

    # El navegador no recibe el correo antes de entrar: la ruta solo responde ok/error
    CDP 'Network.clearBrowserCookies' | Out-Null
    Ir "/login?r=$(Get-Random)"
    Esperar "!!document.querySelector('[data-login-usuario]')" 20000 | Out-Null
    $resp = JS "fetch('/login/ingresar', {method:'POST', headers:{'Content-Type':'application/json'}, body: JSON.stringify({usuario:'$corto', password:'x'})}).then(r => r.text())"
    OK (($resp -notmatch '@') -and ($resp -match 'incorrectos')) 'La respuesta de /login/ingresar no trae el correo' $resp

    # Correo sigue funcionando
    Teclear "document.querySelector('[data-login-usuario]')" $script:QA.email
    Teclear "document.querySelector('input[type=password]')" $script:QA.clave
    ClicEn "document.querySelector('form button[type=submit]')" | Out-Null
    $t = Esperar "location.pathname === '/' && !document.querySelector('[data-login-usuario]')" 20000
    OK ($t -ge 0) 'Entrar con el correo sigue igual' "$t ms"
    OK ((Errores-Pagina) -eq '') 'Sin errores en la página' (Errores-Pagina)
} catch { $script:Resultados.Add("EXCEPCION (línea $($_.InvocationInfo.ScriptLineNumber)) $($_.Exception.Message)") }
finally {
    try { Rest "perfiles?id=eq.$($script:QA.id)" 'Patch' @{ usuario = $original } -Servicio | Out-Null } catch { $script:Resultados.Add("LIMPIEZA usuario QA: $($_.Exception.Message)") }
    try { if ($otro) { Rest "perfiles?id=eq.$($otro.id)" 'Patch' @{ usuario = $null } -Servicio | Out-Null } } catch { $script:Resultados.Add("LIMPIEZA otro: $($_.Exception.Message)") }
    Terminar-QA
}
