---
title: "Novinky v Dataspeceru"
---

Cílem tohoto dokumentu je stručně popsat, jak se změnilo používání Dataspeceru pro tvorbu OFN od verze nasazené na [slovník.gov.cz/generujeme/](https://slovník.gov.cz/generujeme). Náhled nové verze převedenými specifikacemi je dostupný na [dia.preview.dataspecer.com](https://dia.preview.dataspecer.com/).

- Z hlediska uživatelského rozhraní se změnila hlavní stránka se seznamem specifikací. Detail specifikace a samotná tvorba struktur pak zůstaly v podstatě stejné až na drobné změny a doplnění funkcionality.
- Interně Dataspecer používá **aplikační profily**, které jsou popsány níže. Funkcionalitu by neměly ovlivňovat, ale pro pokročilejší použití může být nutné je znát.
- Výsledná specifikace se stále generuje ve formě HTML dokumentace, ale její vzhled i obsah se výrazně liší.

## Nová hlavní stránka

Na hlavní stránce lze vidět seznam specifikací tak, jak je zvykem. Nyní je možné specifikace řadit, filtrovat a vyhledávat. Novou specifikaci pro popis datových struktur lze vytvořit kliknutím na fialové tlačítko „Nová specifikace“ a výběrem třetí dlaždice „Datové schéma“. Pak stačí ponechat výchozí předvolbu „Český sémantický slovník veřejné správy“. Ostatní dvě dlaždice se používají k jiným účelům a nemají ekvivalent ve staré verzi Dataspeceru.

Z hlavní stránky lze přejít na detail specifikace pomocí tlačítka <svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" class="lucide lucide-code h-4 w-4" aria-hidden="true"><path d="m16 18 6-6-6-6"></path><path d="m8 6-6 6 6 6"></path></svg> na příslušném řádku. Další možnosti jsou v rozšířeném menu pod třemi tečkami.

- **Zobrazit dokumentaci** – zobrazí náhled celé dokumentace, tedy i HTML stránky. Náhled pak bude odpovídat tomu, jak bude specifikace finálně vygenerována. Výjimkou jsou adresy URL, které se v náhledu liší, aby náhled mohl správně fungovat.
- **Exportovat specifikaci** – stáhne výsledný soubor ZIP, který lze umístit na web.
- **Upravit šablonu dokumentace** – umožní upravit šablonu HTML dokumentace. Je možné si zobrazit rozdíl oproti originálu.
- **Zálohovat do souboru** – umožní zálohovat celou specifikaci do souboru. Pozor, tuto možnost nezaměňujte s volbou „Exportovat specifikaci“, která vytvoří HTML dokumentaci. Záloha se hodí pro pozdější obnovení specifikace.

Po rozbalení řádku tlačítkem vlevo lze vidět, z jakých interních modelů se specifikace skládá. Pro běžné použití není nutné s nimi pracovat.

---

Ostatní funkce jsou na původních místech. Po kliknutí na <svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" class="lucide lucide-code h-4 w-4" aria-hidden="true"><path d="m16 18 6-6-6-6"></path><path d="m8 6-6 6 6 6"></path></svg> na řádku specifikace se uživatel dostane na její detail, kde lze nastavit způsob generování, adresy URL a další parametry. Lze zde také vybrat specifikace k opětovnému použití.

## Technické změny

Už ve staré verzi Dataspeceru se do specifikace kopírovala ta část konceptuálního modelu SGOVu, která se v ní používala. V této kopii pak uživatel mohl provádět lokální změny, které byly viditelné pouze v dané specifikaci.

Tato myšlenka se nezměnila, ale nyní se uplatňuje systematičtěji pomocí aplikačních profilů. Používané koncepty ze SGOVu se nejprve zkopírují do specifikace, aby případné změny v SGOVu neovlivnily již vytvořenou specifikaci. Toto je uloženo v modelu „Snapshot slovníku Český sémantický slovník veřejné správy“. Následně se z této lokální kopie konceptuálního modelu vytvoří aplikační profil. Ten říká, jak přesně se dané koncepty v rámci specifikace používají. Změna kardinality na úrovni aplikačního profilu pak ovlivní všechny struktury dané specifikace, v nichž se příslušný koncept používá.

## Pokročilé použití

Pokud se změní koncept v SGOVu, je třeba aktualizovat lokální kopii. Na hlavní stránce tedy rozevřeme řádek s danou specifikací a najdeme řádek s pojmenovaný „Snapshot slovníku Český sémantický slovník veřejné správy“. U něj bude ikonka značící aktualizaci <svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" class="lucide lucide-rotate-cw h-4 w-4"><path d="M21 12a9 9 0 1 1-9-9c2.52 0 4.93 1 6.74 2.74L21 8"></path><path d="M21 3v5h-5"></path></svg>. Po kliknutí se provede aktualizace.

---

Pokud diagram co se generuje do HTML dokumentace je nevyhovující, můžeme z hlavní stránky přejít do editoru diagramu po stisknutí tlačítka <svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" class="lucide lucide-shapes h-4 w-4"><path d="M8.3 10a.7.7 0 0 1-.626-1.079L11.4 3a.7.7 0 0 1 1.198-.043L16.3 8.9a.7.7 0 0 1-.572 1.1Z"></path><rect x="3" y="14" width="7" height="7" rx="1"></rect><circle cx="17.5" cy="17.5" r="3.5"></circle></svg>. V levém panelu lokalizujeme model „Aplikační profil pro ...“ a klikneme na 👁️. Tím zobrazíme všechny koncepty na plátně, kde je můžeme uspořádat dle libosti. Po uložení na vrhu stránky se pak použije toto uspořádání pro generování diagramu do HTML dokumentace.

Pozor, koncepty nemažeme, ale skrýváme. Pokud bychom je smazali, rozbijeme si tak specifikaci.
