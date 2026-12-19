import { StrictMode } from "react"
import { createRoot } from "react-dom/client"
import { HashRouter, Route, Routes } from "react-router"
import { TooltipProvider } from "@/components/ui/tooltip"
import { ComponentsPage } from "@/pages/components"
import { HomePage } from "@/pages/home"
import { LoginGate } from "@/pages/login"
import { RegistrationGate } from "@/pages/register"
import { ProjectShell } from "@/pages/project"
import { pages } from "@/pages/registry"
import { loadFonts } from "@/lib/fonts"
import { showStyle } from "@/lib/style"
import { whenStyled } from "@/lib/stylesheet"
import "./index.css"

// The style this browser picked last (lib/style.ts), before the first paint, so the pages open in it.
showStyle()

whenStyled(() => {
  // The pages' own fonts, beside the page: nothing waits for a font (lib/fonts.ts).
  loadFonts()

  createRoot(document.getElementById("root")!).render(
    <StrictMode>
      <TooltipProvider>
        <HashRouter>
          <LoginGate>
            <ProjectShell>
              <RegistrationGate>
                <Routes>
                  <Route path="/" element={<HomePage />} />
                  <Route path="/components" element={<ComponentsPage />} />
                  {pages.map((p) => <Route key={p.path} path={p.path} element={p.element} />)}
                </Routes>
              </RegistrationGate>
            </ProjectShell>
          </LoginGate>
        </HashRouter>
      </TooltipProvider>
    </StrictMode>,
  )
})
