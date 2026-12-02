# Verificação manual — glosa do material e relatórios

O app web não tem runner E2E configurado. Roteiro:

1. Entre como ADMIN, abra uma nota e clique em **Glosa do material**.
2. Marque **Analisado com glosa**, informe um valor menor que o total e salve.
3. Confirme o banner **Análise com glosa** com Valor da Nota, Valor da Glosa e Valor Final a Pagar.
4. Volte à listagem e confirme o badge **Com glosa**.
5. Gere o relatório XLSX e o PDF: não deve haver coluna nem nome de paciente; devem existir Valor da Nota, Valor da Glosa e Valor Final, com totais.
6. Aplique um filtro por paciente e gere de novo: o arquivo não pode conter o nome; o sumário mostra "Filtro de paciente aplicado (nome omitido)".
7. Entre como FORNECEDOR: vê os valores e o badge, mas não vê a ação de escrita.
