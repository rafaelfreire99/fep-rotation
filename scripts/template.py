"""Gera o modelo de Excel para importar equipas (public/modelo-equipa.xlsx)."""
from openpyxl import Workbook
from openpyxl.styles import Alignment, Border, Font, PatternFill, Side
from openpyxl.worksheet.datavalidation import DataValidation
from openpyxl.formatting.rule import FormulaRule
F = lambda **k: Font(name='Arial', size=k.pop('size', 12), **k)
head, fill, line = PatternFill('solid', fgColor='135069'), PatternFill('solid', fgColor='FFF8DC'), Side(style='thin', color='C9D1D9')
box, mid = Border(left=line, right=line, top=line, bottom=line), Alignment(vertical='center', wrap_text=True)
N = 30
wb = Workbook(); s = wb.active; s.title = 'Equipa'
s['A1'] = 'Nome da equipa'; s['A1'].font = F(bold=True); s.merge_cells('A1:B1'); s.merge_cells('C1:E1')
for c in 'CDE': s[f'{c}1'].fill, s[f'{c}1'].border = fill, box
s['C1'].font = F(bold=True, size=14); s['C1'].alignment = mid; s.row_dimensions[1].height = 30
s['A2'] = 'Preenche as células amarelas. Só o número e um dos nomes são obrigatórios.'; s['A2'].font = F(size=10, color='4C5966')
for i, (h, w) in enumerate([('Número', 11), ('Nome completo', 34), ('Nome curto', 20), ('Posição', 18), ('Foto', 14)], 1):
    c = s.cell(4, i, h); c.font = F(bold=True, color='FFFFFF'); c.fill = head; c.border = box; c.alignment = Alignment(vertical='center', horizontal='center' if i in (1, 5) else 'left', indent=0 if i in (1, 5) else 1)
    s.column_dimensions['ABCDE'[i - 1]].width = w
s.row_dimensions[4].height = 26
for r in range(5, 5 + N):
    s.row_dimensions[r].height = 54
    for i in range(1, 6):
        c = s.cell(r, i); c.fill, c.border, c.font = fill, box, F(bold=i == 1); c.alignment = Alignment(vertical='center', horizontal='center' if i == 1 else 'left', wrap_text=True, indent=0 if i == 1 else 1)
last = 4 + N
v = DataValidation(type='list', formula1='"Guarda-redes,Fixo,Ala,Pivô,Universal"', allow_blank=True, errorTitle='Posição', error='Escolhe uma posição da lista.'); s.add_data_validation(v); v.add(f'D5:D{last}')
n = DataValidation(type='whole', operator='between', formula1='0', formula2='99', allow_blank=True, errorTitle='Número', error='Escreve um número de 0 a 99.'); s.add_data_validation(n); n.add(f'A5:A{last}')
s.conditional_formatting.add(f'A5:A{last}', FormulaRule(formula=[f'AND(A5<>"",COUNTIF($A$5:$A${last},A5)>1)'], fill=PatternFill('solid', bgColor='F6B8AE'), font=Font(color='9C1C0C', bold=True)))
s.freeze_panes = 'A5'; s.print_title_rows = '4:4'; s.page_setup.orientation = 'portrait'; s.page_setup.paperSize = 9; s.page_setup.fitToWidth = 1; s.page_setup.fitToHeight = 0; s.sheet_properties.pageSetUpPr.fitToPage = True

q = wb.create_sheet('Quartetos')
q['A1'] = 'Opcional. Escreve o número dos quatro jogadores de campo de cada quarteto.'; q['A1'].font = F(size=10, color='4C5966')
for i, h in enumerate(['Quarteto', 'Jogador 1', 'Jogador 2', 'Jogador 3', 'Jogador 4'], 1):
    c = q.cell(3, i, h); c.font = F(bold=True, color='FFFFFF'); c.fill = head; c.border = box; q.column_dimensions['ABCDE'[i - 1]].width = 24 if i == 1 else 13
for r in range(4, 12):
    q.row_dimensions[r].height = 24
    for i in range(1, 6): c = q.cell(r, i); c.fill, c.border, c.font = fill, box, F(); c.alignment = Alignment(vertical='center', horizontal='left' if i == 1 else 'center')
qn = DataValidation(type='whole', operator='between', formula1='0', formula2='99', allow_blank=True, errorTitle='Número', error='Escreve o número da camisola.'); q.add_data_validation(qn); qn.add('B4:E11'); q.freeze_panes = 'A4'

h = wb.create_sheet('Como preencher'); h.column_dimensions['A'].width = 20; h.column_dimensions['B'].width = 78
rows = [('Nome da equipa', 'Por exemplo, Portugal Sub-19. Se já existir na app uma equipa com este nome, é atualizada.'),
        ('Número', 'De 0 a 99, sem repetir. É pelo número que a app reconhece um jogador que já existe.'),
        ('Nome completo', 'Nome do jogador.'), ('Nome curto', 'O que aparece no cartão durante o jogo. Se ficar vazio, usa o último nome.'),
        ('Posição', 'Escolhe da lista: Guarda-redes, Fixo, Ala, Pivô ou Universal. Vazio conta como Universal.'),
        ('Foto', 'Opcional. Insere a fotografia na célula Foto, na linha do jogador. A app recorta-a em quadrado; podes ajustá-la depois.'),
        ('Quartetos', 'Opcional. Na folha Quartetos, escreve um nome e os números dos quatro jogadores.'),
        ('Importar', 'Na app: Equipas > Importar Excel. Vês a lista antes de guardar.')]
h['A1'] = 'Como preencher'; h['A1'].font = F(bold=True, size=16); h.row_dimensions[1].height = 28
for r, (a, b) in enumerate(rows, 3):
    h.cell(r, 1, a).font = F(bold=True); h.cell(r, 2, b).font = F(); h.cell(r, 1).alignment = Alignment(vertical='top'); h.cell(r, 2).alignment = Alignment(wrap_text=True, vertical='top'); h.row_dimensions[r].height = 34
h['A13'] = 'Exemplo'; h['A13'].font = F(bold=True, size=14)
h['A14'] = 'Número 7   |   Nome completo: Salvador Reis   |   Nome curto: Salvador   |   Posição: Ala'; h['A14'].font = F(italic=True)
h['A15'] = 'Jogador fictício. Esta folha não é importada.'; h['A15'].font = F(size=10, color='4C5966')
for w in (q, h): w.page_setup.paperSize = 9; w.page_setup.fitToWidth = 1; w.page_setup.fitToHeight = 0; w.sheet_properties.pageSetUpPr.fitToPage = True
wb.save('public/modelo-equipa.xlsx')
