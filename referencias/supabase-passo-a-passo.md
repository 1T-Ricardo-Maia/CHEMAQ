# Ligar a nuvem do CHEMAQ (Supabase) — passo a passo

Leva uns 10 minutos e é de graça. Depois disso os dados aparecem iguais em qualquer
computador, celular ou navegador onde você entrar com o seu e-mail.

## 1. Criar o projeto
1. Entre em **https://supabase.com** › **Start your project** e crie a conta (dá para usar o GitHub).
2. **New project**: nome `chemaq`, crie uma senha do banco (guarde, mas o site não usa),
   região **South America (São Paulo)**, plano **Free**. Clique em **Create new project** e espere ~2 min.

## 2. Criar as tabelas
1. No menu da esquerda: **SQL Editor** › **New query**.
2. Copie todo o conteúdo do arquivo [`supabase/schema.sql`](../supabase/schema.sql) do repositório, cole e clique em **Run**.
   Deve aparecer "Success. No rows returned".

## 3. Pegar o endereço e a chave pública
1. **Project Settings** (engrenagem) › **API** (ou **Data API** / **API Keys**).
2. Copie o **Project URL** (`https://xxxx.supabase.co`).
3. Copie a chave **anon public** (ou **publishable**, começa com `sb_publishable_`).
   **Não use** a `service_role` / `secret`: essa dá acesso total e nunca pode ir para o site.

## 4. Ajustar o login
1. **Authentication** › **URL Configuration**:
   - **Site URL**: `https://1t-ricardo-maia.github.io/CHEMAQ/`
   - **Redirect URLs**: adicione `https://1t-ricardo-maia.github.io/CHEMAQ/**`
2. (Opcional) **Authentication** › **Sign In / Providers** › **Email**: se não quiser confirmar o
   e-mail na criação da conta, desligue **Confirm email**.

## 5. Ligar no site
- Mais fácil: mande o Project URL e a chave **anon** para o Claude, que coloca em `js/nuvem-config.js`
  e aí todo aparelho já abre ligado.
- Ou faça você mesmo: no CHEMAQ, **Configurações** › **Nuvem**, cole os dois e clique em **Ligar a nuvem**
  (fica guardado só naquele navegador).

## 6. Entrar
1. Em **Configurações** › **Nuvem**, digite e-mail e senha e clique em **Criar conta (primeira vez)**.
   Se o "Confirm email" estiver ligado, abra o e-mail do Supabase e confirme.
2. Clique em **Entrar**. Os dados que já estão nesse navegador sobem para a nuvem.
3. Nos outros aparelhos: abra o site, **Configurações** › **Nuvem** › **Entrar** com o mesmo e-mail e senha.
   Se aquele aparelho também tiver dados, o site pergunta se junta com os da nuvem.

## 7. Fechar a porta (recomendado)
Depois de criar a sua conta: **Authentication** › **Sign In / Providers** › desligue
**Allow new users to sign up**. Assim ninguém mais consegue criar conta no seu projeto.

## Bom saber
- **Sem internet** o site continua funcionando; o selo no topo mostra "Sem internet · a enviar" e as
  mudanças sobem sozinhas quando a conexão voltar.
- **Dois aparelhos mexendo ao mesmo tempo**: o CHEMAQ junta as duas versões item a item. Se os dois
  mudaram o mesmo item, vale o do aparelho que sincronizou por último.
- **Cópias diárias**: em Configurações › Nuvem › **Cópias diárias na nuvem** dá para voltar os dados
  para qualquer dia dos últimos 45.
- **iPhone**: o app instalado na tela de início tem login separado do Safari; entre com e-mail e senha
  dentro dele (o link por e-mail abre no Safari).
- **Plano grátis**: o Supabase pausa o projeto depois de 7 dias sem nenhum acesso. Se ficar mais de
  uma semana sem internet a bordo, ao voltar entre em supabase.com e clique em **Restore project**;
  os dados continuam lá, e enquanto isso o site segue funcionando com o que está no aparelho.
- O backup em pasta/arquivo continua valendo como segunda garantia.
