/* Projeto Supabase do CHEMAQ (veja referencias/supabase-passo-a-passo.md).
 *
 * Aqui vão só o endereço do projeto e a chave PÚBLICA (anon / publishable).
 * Ela pode ficar no repositório: quem protege os dados são o login e as regras
 * (RLS) das tabelas, que deixam cada usuário ver só os próprios dados.
 * NUNCA coloque aqui a chave service_role / secret.
 *
 * Deixando em branco, o site pede o endereço e a chave em Configurações
 * (guardados só naquele navegador). */
'use strict';

const NUVEM_CONFIG = {
  url: 'https://kswvkpncvdctakpqnnxb.supabase.co',
  anonKey: 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6Imtzd3ZrcG5jdmRjdGFrcHFubnhiIiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTYwNTYyMjQsImV4cCI6MjExMTYzMjIyNH0.zJRL4DdjiMNXDHdiPFryG8G6a0ydpK_hWnhFqesl72A' // chave anon (pública)
};
